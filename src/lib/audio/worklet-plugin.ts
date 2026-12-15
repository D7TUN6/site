import type { AudioEngineState } from './types.js'
import type { AudioPlugin } from './plugin-registry.js'

const moduleLoads = new WeakMap<AudioContext, Promise<boolean>>()

/**
 * Load the shared hardware worklet module once per AudioContext. A failed load
 * resolves false so callers can leave the effect on its dry bypass path instead
 * of breaking playback.
 */
export function loadHardwareWorklets(ctx: AudioContext): Promise<boolean> {
  if (!ctx.audioWorklet) return Promise.resolve(false)
  const existing = moduleLoads.get(ctx)
  if (existing) return existing
  const pending = ctx.audioWorklet
    .addModule('/audio-worklets/hardware-processors.js')
    .then(() => true)
    .catch((err) => {
      console.warn('Hardware worklets failed to load:', err)
      return false
    })
  moduleLoads.set(ctx, pending)
  return pending
}

/**
 * Common graph shape for the four hardware devices:
 *
 *   input ─┬─ bypass ──────────────┬─ output
 *          └─ AudioWorkletNode ─ wet ┘
 *
 * The dry path stays connected while a module loads, and the wet gate only
 * opens once both the node exists and the device is enabled.
 */
export abstract class WorkletPlugin implements AudioPlugin {
  protected ctx: AudioContext
  private processorName: string
  protected input: GainNode
  protected bypass: GainNode
  protected wet: GainNode
  protected output: GainNode
  protected node: AudioWorkletNode | null = null
  protected ready = false
  protected enabled = false
  private loading = false
  private lastState: AudioEngineState | null = null

  constructor(ctx: AudioContext, processorName: string) {
    this.ctx = ctx
    this.processorName = processorName
    this.input = ctx.createGain()
    this.input.gain.value = 1
    this.bypass = ctx.createGain()
    this.bypass.gain.value = 1
    this.wet = ctx.createGain()
    this.wet.gain.value = 0
    this.output = ctx.createGain()
    this.output.gain.value = 1
    this.input.connect(this.bypass)
    this.bypass.connect(this.output)
    this.wet.connect(this.output)
  }

  get inputNode(): AudioNode {
    return this.input
  }

  get outputNode(): AudioNode {
    return this.output
  }

  protected abstract isEnabled(state: AudioEngineState): boolean
  protected abstract buildMessage(state: AudioEngineState): Record<string, unknown>

  connect(prev: AudioNode): AudioNode {
    prev.connect(this.input)
    return this.output
  }

  sync(state: AudioEngineState): void {
    this.lastState = state
    this.enabled = this.isEnabled(state)
    this.applyGates()
    if (this.node) {
      this.send(state)
    }
    void this.load()
  }

  async load(): Promise<void> {
    if (this.ready || this.loading) return
    this.loading = true
    const ok = await loadHardwareWorklets(this.ctx)
    if (!ok) {
      this.loading = false
      return
    }
    try {
      const node = new AudioWorkletNode(this.ctx, this.processorName, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      })
      this.input.connect(node)
      node.connect(this.wet)
      this.node = node
      this.ready = true
      if (this.lastState) this.send(this.lastState)
      this.applyGates()
    } catch (err) {
      console.warn(`AudioWorkletNode ${this.processorName} could not be created:`, err)
    } finally {
      this.loading = false
    }
  }

  private send(state: AudioEngineState): void {
    this.node?.port.postMessage(this.buildMessage(state))
  }

  private applyGates(): void {
    const on = this.enabled && this.ready
    this.bypass.gain.value = on ? 0 : 1
    this.wet.gain.value = on ? 1 : 0
  }

  resetRefs(): void {
    this.input = null!
    this.bypass = null!
    this.wet = null!
    this.output = null!
    this.node = null
    this.ready = false
    this.loading = false
    this.lastState = null
  }

  collectNodes(target: Set<object>): void {
    const nodes: (AudioNode | null)[] = [this.input, this.bypass, this.wet, this.output, this.node]
    for (const n of nodes) {
      if (n) target.add(n)
    }
  }
}
