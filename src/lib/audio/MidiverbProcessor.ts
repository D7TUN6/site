import type { AudioEngineState } from './types.js'
import type { AudioPlugin } from './plugin-registry.js'
import { registerPlugin } from './plugin-registry.js'
import { loadHardwareWorklets } from './worklet-plugin.js'
import { midiverbIrAvailable, midiverbIrGain, midiverbIrUrl } from './midiverb-irs.js'

const CLEAN_MODULE = '/audio-worklets/midiverb-clean.js'

const cleanLoads = new WeakMap<AudioContext, Promise<boolean>>()

/** Load the clean-room algorithmic engine next to the shared worklets. */
function loadCleanModule(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet) return Promise.resolve(false)
  const existing = cleanLoads.get(ctx)
  if (existing) return existing
  const pending = ctx.audioWorklet
    .addModule(CLEAN_MODULE)
    .then(() => true)
    .catch((err) => {
      console.warn('Midiverb clean engine failed to load:', err)
      return false
    })
  cleanLoads.set(ctx, pending)
  return pending
}

function ramp(param: AudioParam, value: number, ctx: AudioContext, seconds = 0.03): void {
  const now = ctx.currentTime
  param.cancelScheduledValues(now)
  param.setTargetAtTime(value, now, seconds)
}

/**
 * Alesis Midiverb II.
 *
 * Two playback engines share one mixer:
 *
 *   algo    the independent algorithmic emulation at the deployed tick rate
 *   convol  the measured hardware response for the selected program
 *
 * Programs 50-89 (flange/chorus) and 95 have no usable capture yet, so
 * convolution mode quietly falls back to the algorithmic engine for those.
 * The MIX and OUTPUT knobs and the INPUT trim live here rather than inside the
 * worklet so both engines hear the same gain staging.
 */
export class MidiverbProcessor implements AudioPlugin {
  private ctx: AudioContext
  private input: GainNode
  private output: GainNode
  private bypass: GainNode
  private dryGain: GainNode
  private inGain: GainNode
  private convInGain: GainNode
  private outGain: GainNode
  private wetGain: GainNode
  private algoGain: GainNode
  private convGain: GainNode
  private wetSum: GainNode
  private dspTap: GainNode

  private convolver: ConvolverNode
  private algoNode: AudioWorkletNode | null = null

  private ready = false
  private loading = false
  private last: AudioEngineState | null = null

  private program = 16
  private mode: 'algo' | 'convol' = 'algo'
  private irCache = new Map<number, AudioBuffer>()
  private irLoading = new Set<number>()
  private irFailed = new Set<number>()

  constructor(ctx: AudioContext) {
    this.ctx = ctx

    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.bypass = ctx.createGain()
    this.dryGain = ctx.createGain()
    this.inGain = ctx.createGain()
    this.convInGain = ctx.createGain()
    this.outGain = ctx.createGain()
    this.wetGain = ctx.createGain()
    this.algoGain = ctx.createGain()
    this.convGain = ctx.createGain()
    this.wetSum = ctx.createGain()
    this.dspTap = ctx.createGain()
    this.convolver = ctx.createConvolver()

    this.bypass.gain.value = 1
    this.dryGain.gain.value = 0
    this.inGain.gain.value = 1
    this.convInGain.gain.value = 1
    this.outGain.gain.value = 1
    this.wetGain.gain.value = 0
    this.algoGain.gain.value = 0
    this.convGain.gain.value = 0
    this.convolver.normalize = false

    // Power-off bypass plus the dry half of the MIX blend, summed at the output.
    this.input.connect(this.bypass)
    this.bypass.connect(this.output)
    this.input.connect(this.dryGain)
    this.dryGain.connect(this.output)

    // Wet bus: either the algorithmic node or the convolution engine.
    this.input.connect(this.inGain)
    this.input.connect(this.convInGain)
    this.convInGain.connect(this.convolver)
    this.convolver.connect(this.convGain)
    this.convGain.connect(this.wetSum)
    this.algoGain.connect(this.wetSum)

    // Wet DSP output before the MIX and OUTPUT controls, so the overload lamp
    // sees the processor's own signal rather than the source or user levels.
    this.convGain.connect(this.dspTap)
    this.algoGain.connect(this.dspTap)

    this.wetSum.connect(this.wetGain)
    this.wetGain.connect(this.output)
    this.output.connect(this.outGain)
  }

  get inputNode(): AudioNode {
    return this.input
  }

  get dspNode(): AudioNode {
    return this.dspTap
  }

  get outputNode(): AudioNode {
    return this.outGain
  }

  connect(prev: AudioNode): AudioNode {
    prev.connect(this.input)
    return this.outGain
  }

  sync(state: AudioEngineState): void {
    this.last = state
    this.program = state.midiverbProgram
    this.mode = state.midiverbMode

    const enabled = state.midiverbEnabled
    const useIr =
      this.mode === 'convol' &&
      midiverbIrAvailable(this.program) &&
      !this.irFailed.has(this.program)
    const irReady = useIr && this.irCache.has(this.program)

    // Cached responses still have to be selected on the convolver. Only
    // reassign when the buffer actually changes, otherwise every knob move
    // would clear the convolution tail.
    if (irReady) {
      const ir = this.irCache.get(this.program)
      if (ir && this.convolver.buffer !== ir) this.convolver.buffer = ir
    }

    ramp(this.bypass.gain, enabled && this.ready ? 0 : 1, this.ctx)
    ramp(this.dryGain.gain, enabled && this.ready ? 1 - state.midiverbMix : 0, this.ctx)
    ramp(this.wetGain.gain, enabled && this.ready ? state.midiverbMix : 0, this.ctx)
    ramp(this.outGain.gain, enabled ? state.midiverbOutput : 1, this.ctx)
    // The input trim lands just in front of both engines, so it can push the
    // algorithmic model into its overload region without touching the dry
    // signal. The captures were made at unity, so convolution gets a plain
    // linear trim.
    ramp(this.inGain.gain, state.midiverbInput, this.ctx)
    ramp(this.convInGain.gain, state.midiverbInput, this.ctx)

    const algoAudible = enabled && this.ready && !irReady
    ramp(this.algoGain.gain, algoAudible ? 1 : 0, this.ctx)
    ramp(this.convGain.gain, enabled && this.ready && irReady ? midiverbIrGain(this.program) : 0, this.ctx)

    if (this.algoNode) {
      this.algoNode.port.postMessage({
        program: this.program,
        active: algoAudible,
      })
    }

    if (enabled && useIr && !irReady) void this.loadIr(this.program)
    void this.load()
  }

  async load(): Promise<void> {
    if (this.ready || this.loading) return
    this.loading = true
    try {
      const [cleanOk, sharedOk] = await Promise.all([
        loadCleanModule(this.ctx),
        loadHardwareWorklets(this.ctx),
      ])
      if (!sharedOk) return
      if (!cleanOk) console.warn('Midiverb clean engine unavailable; ALGO mode will be silent.')

      const node = new AudioWorkletNode(this.ctx, 'midiverb-clean-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: { program: this.program, active: true },
      })
      this.inGain.connect(node)
      node.connect(this.algoGain)
      this.algoNode = node
      this.ready = true
      if (this.last) this.sync(this.last)
    } catch (err) {
      console.warn('Midiverb processor could not be created:', err)
    } finally {
      this.loading = false
    }
  }

  private async loadIr(program: number): Promise<void> {
    if (this.irCache.has(program) || this.irLoading.has(program)) return
    const url = midiverbIrUrl(program)
    if (!url) return
    this.irLoading.add(program)
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer())
      this.irCache.set(program, buffer)
      if (this.last && this.last.midiverbProgram === program && this.last.midiverbMode === 'convol') {
        this.convolver.buffer = buffer
        this.sync(this.last)
      }
    } catch (err) {
      console.warn(`Midiverb impulse response ${program} failed to load:`, err)
      // Keep the selected program audible rather than leaving CONVOL silent
      // until the page is reloaded.
      this.irFailed.add(program)
      if (this.last && this.last.midiverbProgram === program && this.last.midiverbMode === 'convol') {
        this.sync(this.last)
      }
    } finally {
      this.irLoading.delete(program)
    }
  }

  resetRefs(): void {
    this.input = null!
    this.output = null!
    this.bypass = null!
    this.dryGain = null!
    this.inGain = null!
    this.convInGain = null!
    this.outGain = null!
    this.wetGain = null!
    this.algoGain = null!
    this.convGain = null!
    this.wetSum = null!
    this.dspTap = null!
    this.convolver = null!
    this.algoNode = null
    this.ready = false
    this.loading = false
    this.last = null
    this.irCache.clear()
    this.irLoading.clear()
    this.irFailed.clear()
  }

  collectNodes(target: Set<object>): void {
    const nodes: (AudioNode | null)[] = [
      this.input,
      this.output,
      this.bypass,
      this.dryGain,
      this.inGain,
      this.convInGain,
      this.outGain,
      this.wetGain,
      this.algoGain,
      this.convGain,
      this.wetSum,
      this.dspTap,
      this.convolver,
      this.algoNode,
    ]
    for (const node of nodes) {
      if (node) target.add(node)
    }
  }
}

registerPlugin('midiverb', MidiverbProcessor)
