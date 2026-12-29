import {
  type EqBand,
  type EqPresetName,
  type Quality,
  type CassetteType,
  type DeckType,
  type DimensionCVariant,
  type BiscuitFilterMode,
  type BiscuitBrain,
  type MidiverbMode,
  type AudioEngineState,
  type PatchNodeId,
  type PatchRoute,
  EQ_PRESETS,
  defaultEqBands,
  sanitizeEqBands,
} from './types.js'
import { AudioStateManager } from './AudioStateManager.js'
import { BiscuitProcessor } from './BiscuitProcessor.js'
import { DimensionCProcessor } from './DimensionCProcessor.js'
import { SpaceEchoProcessor } from './SpaceEchoProcessor.js'
import { MidiverbProcessor } from './MidiverbProcessor.js'
import { EqProcessor } from './EqProcessor.js'
import { DeckProcessor } from './DeckProcessor.js'
import { TapeProcessor } from './TapeProcessor.js'
import { createPlugins } from './plugin-registry.js'
import { DEFAULT_PATCH_ROUTES } from './AudioStateManager.js'

export type {
  EqPresetName,
  Quality,
  CassetteType,
  DeckType,
  BiscuitFilterMode,
  BiscuitBrain,
  PatchNodeId,
  PatchRoute,
}

// ── Setter Config ──

type ProcName =
  | 'biscuitProc'
  | 'dimensionProc'
  | 'spaceEchoProc'
  | 'midiverbProc'
  | 'deckProc'
  | 'eqProc'
  | 'tapeProc'
type ClampSpec = [number, number] | 'boolean'

type SetterSpec = {
  key: keyof AudioEngineState
  proc: ProcName | ProcName[]
  clamp?: ClampSpec
  round?: boolean
}

const SETTER_SPECS: Record<string, SetterSpec> = {
  setTapeEnabled: { key: 'tapeEnabled', proc: ['tapeProc', 'deckProc'], clamp: 'boolean' },
  setTapeSaturation: { key: 'tapeSaturation', proc: 'tapeProc', clamp: [0, 1] },
  setCassetteType: { key: 'cassetteType', proc: 'tapeProc' },
  setTapeBias: { key: 'tapeBias', proc: 'tapeProc', clamp: [0, 1] },
  setTapeNoise: { key: 'tapeNoise', proc: 'tapeProc', clamp: [0, 1] },
  setTapeWow: { key: 'tapeWow', proc: 'deckProc', clamp: [0, 1] },
  setTapeFlutter: { key: 'tapeFlutter', proc: 'deckProc', clamp: [0, 1] },
  setDeckMechanism: { key: 'deckMechanism', proc: 'deckProc' },
  setDolbyC: { key: 'dolbyC', proc: 'deckProc', clamp: 'boolean' },

  // Boss DC-2W
  setDimensionCEnabled: { key: 'dimensionCEnabled', proc: 'dimensionProc', clamp: 'boolean' },
  setDimensionCVariant: { key: 'dimensionCVariant', proc: 'dimensionProc' },
  setDimensionCMode: { key: 'dimensionCMode', proc: 'dimensionProc', clamp: [0, 9], round: true },
  setDimensionCLevel: { key: 'dimensionCLevel', proc: 'dimensionProc', clamp: [0, 1] },
  setDimensionCDepth: { key: 'dimensionCDepth', proc: 'dimensionProc', clamp: [0, 1] },

  // Roland RE-201
  setSpaceEchoEnabled: { key: 'spaceEchoEnabled', proc: 'spaceEchoProc', clamp: 'boolean' },
  setSpaceEchoMode: { key: 'spaceEchoMode', proc: 'spaceEchoProc', clamp: [1, 12], round: true },
  setSpaceEchoRate: { key: 'spaceEchoRate', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoIntensity: { key: 'spaceEchoIntensity', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoBass: { key: 'spaceEchoBass', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoTreble: { key: 'spaceEchoTreble', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoEchoVolume: { key: 'spaceEchoEchoVolume', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoReverbVolume: { key: 'spaceEchoReverbVolume', proc: 'spaceEchoProc', clamp: [0, 1] },
  setSpaceEchoStereo: { key: 'spaceEchoStereo', proc: 'spaceEchoProc', clamp: [0, 1] },

  // Alesis Midiverb II
  setMidiverbEnabled: { key: 'midiverbEnabled', proc: 'midiverbProc', clamp: 'boolean' },
  setMidiverbMode: { key: 'midiverbMode', proc: 'midiverbProc' },
  setMidiverbProgram: { key: 'midiverbProgram', proc: 'midiverbProc', clamp: [1, 99], round: true },
  setMidiverbInput: { key: 'midiverbInput', proc: 'midiverbProc', clamp: [0, 1] },
  setMidiverbMix: { key: 'midiverbMix', proc: 'midiverbProc', clamp: [0, 1] },
  setMidiverbOutput: { key: 'midiverbOutput', proc: 'midiverbProc', clamp: [0, 1] },

  // OTO Biscuit
  setBiscuitEnabled: { key: 'biscuitEnabled', proc: 'biscuitProc', clamp: 'boolean' },
  setBiscuitDrive: { key: 'biscuitDrive', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitClock: { key: 'biscuitClock', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitNaked: { key: 'biscuitNaked', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitDressed: { key: 'biscuitDressed', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitFreq: { key: 'biscuitFreq', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitQ: { key: 'biscuitQ', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitFilter: { key: 'biscuitFilter', proc: 'biscuitProc' },
  setBiscuitBits: { key: 'biscuitBits', proc: 'biscuitProc', clamp: [0, 255], round: true },
  setBiscuitInvert: { key: 'biscuitInvert', proc: 'biscuitProc', clamp: [0, 255], round: true },
  setBiscuitBrain: { key: 'biscuitBrain', proc: 'biscuitProc' },
  setBiscuitBrainOn: { key: 'biscuitBrainOn', proc: 'biscuitProc', clamp: 'boolean' },
  setBiscuitBrainAmount: { key: 'biscuitBrainAmount', proc: 'biscuitProc', clamp: [0, 1] },
  setBiscuitBrainRate: { key: 'biscuitBrainRate', proc: 'biscuitProc', clamp: [0, 1] },
}

const gcAnchor = new Set<object>()

class AudioEngine {
  private stateManager = new AudioStateManager()
  private ctx: AudioContext | null = null
  private source: MediaElementAudioSourceNode | null = null
  private sourceConnected = false
  private _audioElement: HTMLAudioElement | null = null
  private initialized = false
  private graphBuilt = false

  private biscuitProc!: BiscuitProcessor
  private dimensionProc!: DimensionCProcessor
  private spaceEchoProc!: SpaceEchoProcessor
  private midiverbProc!: MidiverbProcessor
  private eqProc!: EqProcessor
  private deckProc!: DeckProcessor
  private tapeProc!: TapeProcessor

  private _killBypass: GainNode | null = null
  private normGain: GainNode | null = null
  private limiter: DynamicsCompressorNode | null = null
  private limiterDry: GainNode | null = null
  private limiterWet: GainNode | null = null
  private limiterForceOn = false
  private masterGain: GainNode | null = null
  private graphInput: GainNode | null = null
  private rackOutput: GainNode | null = null
  private patchConnections: { src: AudioNode; dst: AudioNode }[] = []
  private masterGainValue = 1
  private normGainValue = 1
  private _killSwitch = false

  get state(): Readonly<AudioEngineState> {
    return this.stateManager.state
  }

  get audioStateManager(): AudioStateManager {
    return this.stateManager
  }

  subscribe(fn: (state: AudioEngineState) => void): () => void {
    return this.stateManager.subscribe(fn)
  }

  private emit(): void {
    this.updateLimiterRouting()
    this.stateManager.emit()
    this.stateManager.persist()
  }

  init(audioElement: HTMLAudioElement): void {
    if (this.initialized) return
    this._audioElement = audioElement
    this.initialized = true
  }

  ensureContextSync(): boolean {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume()
      }
      return this.ctx.state !== 'closed'
    }
    const AC =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return false
    this.ctx = new AC()
    this.graphBuilt = false
    return true
  }

  async resume(): Promise<void> {
    if (!this.ctx || this.ctx.state === 'closed') return
    await this.ensureRunning()
    if (!this.graphBuilt) {
      this.ensureGraphSync()
      this.emit()
    }
  }

  private async ensureRunning(): Promise<void> {
    if (!this.ctx || this.ctx.state === 'closed') return
    if (this.ctx.state !== 'running') {
      await this.ctx.resume()
    }
  }

  async resumeContext(): Promise<void> {
    return this.resume()
  }

  async prepareForPlayback(): Promise<boolean> {
    if (!this.ensureContextSync()) return false
    await this.ensureRunning()
    if (!this.graphBuilt) {
      this.ensureGraphSync()
      this.emit()
    }
    return true
  }

  suspend(): void {
    this.ctx?.suspend()
  }

  destroy(): void {
    this.deckProc?.stopChewTimer()
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close()
    }
    gcAnchor.clear()
    this.resetRefs()
    this.initialized = false
    this.graphBuilt = false
  }

  private resetRefs(): void {
    this.ctx = null
    this.source = null
    this.sourceConnected = false
    this._audioElement = null

    this.biscuitProc?.resetRefs()
    this.dimensionProc?.resetRefs()
    this.spaceEchoProc?.resetRefs()
    this.midiverbProc?.resetRefs()
    this.eqProc?.resetRefs()
    this.deckProc?.resetRefs()
    this.tapeProc?.resetRefs()

    this._killBypass = null
    this.normGain = null
    this.limiter = null
    this.limiterDry = null
    this.limiterWet = null
    this.masterGain = null
    this.graphInput = null
    this.rackOutput = null
    this.patchConnections = []
    this.graphBuilt = false
  }

  setMasterGain(value: number): void {
    this.masterGainValue = Math.max(0, Math.min(1, value))
    if (this.masterGain) {
      this.masterGain.gain.value = this.masterGainValue
    }
  }

  // Visualisation tap on the master bus. Returns an AnalyserNode that must be
  // disconnected via the returned fn when the consumer unmounts. Inert when the
  // DSP graph has not been built yet (no playback started), so callers should
  // re-request after 'play'.
  createScopeAnalyser(): { analyser: AnalyserNode; disconnect: () => void } | null {
    if (!this.ctx || this.ctx.state === 'closed' || !this.masterGain) return null
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = 2048
    // The default -30 dB ceiling pins most music bins at full scale, turning
    // the spectrum into a flat clipped wall. Leave headroom so bar heights
    // keep their dynamic range without changing the audio path.
    analyser.minDecibels = -95
    analyser.maxDecibels = -10
    analyser.smoothingTimeConstant = 0.7
    this.masterGain.connect(analyser)
    gcAnchor.add(analyser)
    return {
      analyser,
      disconnect: () => {
        try {
          analyser.disconnect()
        } catch {
          /* already detached */
        }
        gcAnchor.delete(analyser)
      },
    }
  }

  // Meter tap for the RE-201 VU. Reads the device input (record level), which
  // is what the hardware meter monitors. Inert until the DSP graph exists, so
  // callers should retry after 'play'.
  createSpaceEchoAnalyser(): { analyser: AnalyserNode; disconnect: () => void } | null {
    const tap = this.spaceEchoProc?.inputNode
    if (!this.ctx || this.ctx.state === 'closed' || !tap) return null
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = 2048
    tap.connect(analyser)
    gcAnchor.add(analyser)
    return {
      analyser,
      disconnect: () => {
        try {
          analyser.disconnect()
        } catch {
          /* already detached */
        }
        gcAnchor.delete(analyser)
      },
    }
  }

  // Taps the Midiverb's wet DSP output, so the OVLD lamp reports processing
  // overload rather than how hot the source or the INPUT trim happens to be.
  createMidiverbAnalyser(): { analyser: AnalyserNode; disconnect: () => void } | null {
    const tap = this.midiverbProc?.dspNode
    if (!this.ctx || this.ctx.state === 'closed' || !tap) return null
    const analyser = this.ctx.createAnalyser()
    analyser.fftSize = 2048
    tap.connect(analyser)
    gcAnchor.add(analyser)
    return {
      analyser,
      disconnect: () => {
        try {
          analyser.disconnect()
        } catch {
          /* already detached */
        }
        gcAnchor.delete(analyser)
      },
    }
  }

  setNormGain(value: number): void {
    this.normGainValue = Math.max(0, value)
    if (this.normGain) {
      this.normGain.gain.value = this.normGainValue
    }
  }

  private ensureGraphSync(): void {
    if (!this.ctx || this.graphBuilt || this.ctx.state === 'closed') return
    gcAnchor.clear()
    this.buildGraph()
    this.graphBuilt = true
    this.syncAll()
    void this.primeHardwareWorklets()
  }

  private primeHardwareWorklets(): void {
    void this.biscuitProc?.load()
    void this.dimensionProc?.load()
    void this.spaceEchoProc?.load()
    void this.midiverbProc?.load()
  }

  private buildGraph(): void {
    const ctx = this.ctx!

    this.graphInput = ctx.createGain()
    this.graphInput.gain.value = 1
    this.attachSource()

    // Instantiate every processor without auto-chaining. The four hardware
    // units are wired by the patch routes; the EQ, deck and tape stay fixed
    // downstream of the rack.
    const plugins = createPlugins(ctx)

    for (const p of plugins) {
      if (p instanceof BiscuitProcessor) this.biscuitProc = p
      else if (p instanceof DimensionCProcessor) this.dimensionProc = p
      else if (p instanceof SpaceEchoProcessor) this.spaceEchoProc = p
      else if (p instanceof MidiverbProcessor) this.midiverbProc = p
      else if (p instanceof EqProcessor) this.eqProc = p
      else if (p instanceof DeckProcessor) this.deckProc = p
      else if (p instanceof TapeProcessor) this.tapeProc = p
    }

    this.rackOutput = ctx.createGain()
    this.rackOutput.gain.value = 1

    let fixedOut: AudioNode = this.rackOutput
    fixedOut = this.eqProc.connect(fixedOut)
    fixedOut = this.deckProc.connect(fixedOut)
    fixedOut = this.tapeProc.connect(fixedOut)

    this._killBypass = ctx.createGain()
    this._killBypass.gain.value = 1
    fixedOut.connect(this._killBypass)

    this.normGain = ctx.createGain()
    this.normGain.gain.value = 1
    this._killBypass.connect(this.normGain)

    // Safety ceiling only. The previous always-on -1 dBFS / 20:1 compressor
    // acted as a hidden analogue-style limiter and crushed normal masters;
    // keep the limiter out of the clean path entirely and let it only catch
    // real overs above 0 dBFS when an effect or EQ is active.
    this.limiter = ctx.createDynamicsCompressor()
    this.limiter.threshold.value = 0
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.003
    this.limiter.release.value = 0.1

    this.limiterDry = ctx.createGain()
    this.limiterDry.gain.value = 1
    this.limiterWet = ctx.createGain()
    this.limiterWet.gain.value = 0

    this.masterGain = ctx.createGain()
    this.masterGain.gain.value = this.masterGainValue

    this.normGain.connect(this.limiter)
    this.limiter.connect(this.limiterWet)
    this.limiterWet.connect(this.masterGain)
    this.normGain.connect(this.limiterDry)
    this.limiterDry.connect(this.masterGain)
    this.masterGain.connect(ctx.destination)

    gcAnchor.add(ctx)
    for (const p of plugins) {
      p.collectNodes(gcAnchor)
    }

    const extraNodes: (AudioNode | null)[] = [
      this.source,
      this.graphInput,
      this.rackOutput,
      this._killBypass,
      this.normGain,
      this.limiter,
      this.limiterDry,
      this.limiterWet,
      this.masterGain,
    ]
    for (const n of extraNodes) {
      if (n) gcAnchor.add(n)
    }

    this.applyPatchRoutes()
  }

  // ── Patchable rack routing ──

  get patchRoutes(): readonly PatchRoute[] {
    return this.stateManager.state.patchRoutes
  }

  private resolvePatchOutput(node: PatchNodeId): AudioNode | null {
    if (node === 'input') return this.graphInput
    if (node === 'output') return null
    if (node === 'biscuit') return this.biscuitProc?.outputNode ?? null
    if (node === 'dimension') return this.dimensionProc?.outputNode ?? null
    if (node === 'spaceEcho') return this.spaceEchoProc?.outputNode ?? null
    return this.midiverbProc?.outputNode ?? null
  }

  private resolvePatchInput(node: PatchNodeId): AudioNode | null {
    if (node === 'output') return this.rackOutput
    if (node === 'input') return null
    if (node === 'biscuit') return this.biscuitProc?.inputNode ?? null
    if (node === 'dimension') return this.dimensionProc?.inputNode ?? null
    if (node === 'spaceEcho') return this.spaceEchoProc?.inputNode ?? null
    return this.midiverbProc?.inputNode ?? null
  }

  private applyPatchRoutes(): void {
    for (const connection of this.patchConnections) {
      try {
        connection.src.disconnect(connection.dst)
      } catch {
        // The connection may already be gone after a graph rebuild.
      }
    }
    this.patchConnections = []

    if (!this.ctx || !this.graphInput || !this.rackOutput) return

    const connected = new Set<string>()
    for (const route of this.stateManager.state.patchRoutes) {
      const key = `${route.from}->${route.to}`
      if (connected.has(key)) continue
      const src = this.resolvePatchOutput(route.from)
      const dst = this.resolvePatchInput(route.to)
      if (!src || !dst || src === dst) continue
      try {
        src.connect(dst)
        connected.add(key)
        this.patchConnections.push({ src, dst })
      } catch (err) {
        console.warn('Failed to apply patch route:', route, err)
      }
    }
  }

  connectPatch(from: PatchNodeId, to: PatchNodeId): boolean {
    if (from === to || from === 'output' || to === 'input') return false
    const routes = this.stateManager.state.patchRoutes
    if (routes.some((route) => route.from === from && route.to === to)) return false
    const route: PatchRoute = {
      id: `patch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      from,
      to,
    }
    this.stateManager.getRawState().patchRoutes = [...routes, route]
    this.applyPatchRoutes()
    this.emit()
    return true
  }

  disconnectPatch(id: string): void {
    const routes = this.stateManager.state.patchRoutes
    const next = routes.filter((route) => route.id !== id)
    if (next.length === routes.length) return
    this.stateManager.getRawState().patchRoutes = next
    this.applyPatchRoutes()
    this.emit()
  }

  disconnectJack(node: PatchNodeId, side: 'in' | 'out'): void {
    const routes = this.stateManager.state.patchRoutes
    const next = routes.filter((route) => (side === 'out' ? route.from !== node : route.to !== node))
    if (next.length === routes.length) return
    this.stateManager.getRawState().patchRoutes = next
    this.applyPatchRoutes()
    this.emit()
  }

  clearPatchRoutes(): void {
    if (this.stateManager.state.patchRoutes.length === 0) return
    this.stateManager.getRawState().patchRoutes = []
    this.applyPatchRoutes()
    this.emit()
  }

  resetPatchRoutes(): void {
    this.stateManager.getRawState().patchRoutes = DEFAULT_PATCH_ROUTES.map((route) => ({ ...route }))
    this.applyPatchRoutes()
    this.emit()
  }

  attachSource(): void {
    if (!this.ctx || !this._audioElement || !this.graphInput) return
    if (!this.source) {
      this.source = this.ctx.createMediaElementSource(this._audioElement)
      gcAnchor.add(this.source)
    }
    if (!this.sourceConnected) {
      this.source.connect(this.graphInput)
      this.sourceConnected = true
    }
  }

  // ── EQ ──

  setEqBands(bands: EqBand[]): void {
    const clean = sanitizeEqBands(bands)
    if (!clean) return
    const raw = this.stateManager.getRawState()
    raw.eqBands = clean
    raw.eqPreset = 'manual'
    if (this.graphBuilt) this.eqProc.sync(raw)
    this.emit()
  }

  setEqBandGain(index: number, gain: number): void {
    const raw = this.stateManager.getRawState()
    const g = Math.max(-40, Math.min(40, gain))
    raw.eqBands = raw.eqBands.map((b, i) => (i === index ? { ...b, gain: g } : b))
    raw.eqPreset = 'manual'
    if (this.graphBuilt) this.eqProc.sync(raw)
    this.emit()
  }

  setEqPreampDb(db: number): void {
    const raw = this.stateManager.getRawState()
    raw.eqPreampDb = Math.max(-24, Math.min(24, db))
    if (this.graphBuilt) this.eqProc.sync(raw)
    this.emit()
  }

  setEqPreset(preset: EqPresetName): void {
    const raw = this.stateManager.getRawState()
    raw.eqPreset = preset
    if (preset !== 'manual') {
      raw.eqBands = defaultEqBands(EQ_PRESETS[preset])
      raw.eqPreampDb = 0
    }
    if (this.graphBuilt) this.eqProc.sync(raw)
    this.emit()
  }

  resetEq(): void {
    const raw = this.stateManager.getRawState()
    raw.eqBands = defaultEqBands()
    raw.eqPreampDb = 0
    raw.eqPreset = 'manual'
    if (this.graphBuilt) this.eqProc.sync(raw)
    this.emit()
  }

  // ── Tape ──

  setTapeEnabled(enabled: boolean): void {
    this.setField('setTapeEnabled', enabled)
  }
  setTapeSaturation(s: number): void {
    this.setField('setTapeSaturation', s)
  }
  setCassetteType(type: CassetteType): void {
    this.setField('setCassetteType', type)
  }
  setTapeBias(b: number): void {
    this.setField('setTapeBias', b)
  }
  setTapeNoise(n: number): void {
    this.setField('setTapeNoise', n)
  }
  setTapeWow(w: number): void {
    this.setField('setTapeWow', w)
  }
  setTapeFlutter(f: number): void {
    this.setField('setTapeFlutter', f)
  }
  setDeckMechanism(deck: DeckType): void {
    this.setField('setDeckMechanism', deck)
  }

  setTanashinWear(w: number): void {
    const raw = this.stateManager.getRawState()
    raw.tanashinWear = Math.max(0, Math.min(1, w))
    if (this.graphBuilt) {
      this.deckProc.setTanashinWear(raw.tanashinWear, raw.deckMechanism)
    }
    this.emit()
  }

  setDolbyC(enabled: boolean): void {
    this.setField('setDolbyC', enabled)
  }

  // ── Boss DC-2W ──

  setDimensionCEnabled(enabled: boolean): void {
    this.setField('setDimensionCEnabled', enabled)
  }
  setDimensionCVariant(variant: DimensionCVariant): void {
    this.setField('setDimensionCVariant', variant)
  }
  setDimensionCMode(mode: number): void {
    this.setField('setDimensionCMode', mode)
  }
  setDimensionCLevel(level: number): void {
    this.setField('setDimensionCLevel', level)
  }
  setDimensionCDepth(depth: number): void {
    this.setField('setDimensionCDepth', depth)
  }

  // ── Roland RE-201 Space Echo ──

  setSpaceEchoEnabled(enabled: boolean): void {
    this.setField('setSpaceEchoEnabled', enabled)
  }
  setSpaceEchoMode(mode: number): void {
    this.setField('setSpaceEchoMode', mode)
  }
  setSpaceEchoRate(rate: number): void {
    this.setField('setSpaceEchoRate', rate)
  }
  setSpaceEchoIntensity(intensity: number): void {
    this.setField('setSpaceEchoIntensity', intensity)
  }
  setSpaceEchoBass(bass: number): void {
    this.setField('setSpaceEchoBass', bass)
  }
  setSpaceEchoTreble(treble: number): void {
    this.setField('setSpaceEchoTreble', treble)
  }
  setSpaceEchoEchoVolume(volume: number): void {
    this.setField('setSpaceEchoEchoVolume', volume)
  }
  setSpaceEchoReverbVolume(volume: number): void {
    this.setField('setSpaceEchoReverbVolume', volume)
  }
  setSpaceEchoStereo(width: number): void {
    this.setField('setSpaceEchoStereo', width)
  }

  // ── Alesis Midiverb II ──

  setMidiverbEnabled(enabled: boolean): void {
    this.setField('setMidiverbEnabled', enabled)
  }
  setMidiverbMode(mode: MidiverbMode): void {
    this.setField('setMidiverbMode', mode === 'convol' ? 'convol' : 'algo')
  }
  setMidiverbProgram(program: number): void {
    this.setField('setMidiverbProgram', program)
  }
  setMidiverbInput(input: number): void {
    this.setField('setMidiverbInput', input)
  }
  setMidiverbMix(mix: number): void {
    this.setField('setMidiverbMix', mix)
  }
  setMidiverbOutput(output: number): void {
    this.setField('setMidiverbOutput', output)
  }

  // ── OTO Biscuit ──

  setBiscuitEnabled(enabled: boolean): void {
    this.setField('setBiscuitEnabled', enabled)
  }
  setBiscuitDrive(drive: number): void {
    this.setField('setBiscuitDrive', drive)
  }
  setBiscuitClock(clock: number): void {
    this.setField('setBiscuitClock', clock)
  }
  setBiscuitNaked(naked: number): void {
    this.setField('setBiscuitNaked', naked)
  }
  setBiscuitDressed(dressed: number): void {
    this.setField('setBiscuitDressed', dressed)
  }
  setBiscuitFreq(freq: number): void {
    this.setField('setBiscuitFreq', freq)
  }
  setBiscuitQ(q: number): void {
    this.setField('setBiscuitQ', q)
  }
  setBiscuitFilter(filter: BiscuitFilterMode): void {
    this.setField('setBiscuitFilter', filter)
  }
  setBiscuitBits(bits: number): void {
    this.setField('setBiscuitBits', bits)
  }
  setBiscuitInvert(invert: number): void {
    this.setField('setBiscuitInvert', invert)
  }
  setBiscuitBrain(brain: BiscuitBrain): void {
    this.setField('setBiscuitBrain', brain)
  }
  setBiscuitBrainOn(enabled: boolean): void {
    this.setField('setBiscuitBrainOn', enabled)
  }
  setBiscuitBrainAmount(amount: number): void {
    this.setField('setBiscuitBrainAmount', amount)
  }
  setBiscuitBrainRate(rate: number): void {
    this.setField('setBiscuitBrainRate', rate)
  }

  // ── Quality ──

  setQuality(q: Quality): void {
    // Quality selects the actual stream: the player re-requests the track via
    // /api/stream (transcoded) or the HLS playlist for the "medium" preset.
    // It does not fake quality with the bitcrusher effect.
    const raw = this.stateManager.getRawState()
    raw.quality = q
    this.emit()
  }

  setNormalizationMode(mode: 'standard' | 'off'): void {
    const raw = this.stateManager.getRawState()
    raw.normalizationMode = mode
    this.emit()
  }

  setLimiterBypass(useLimiter: boolean): void {
    this.limiterForceOn = useLimiter
    this.updateLimiterRouting()
  }

  private updateLimiterRouting(): void {
    if (!this.limiterDry || !this.limiterWet) return
    const state = this.stateManager.state
    const hardwareActive =
      state.biscuitEnabled || state.dimensionCEnabled || state.spaceEchoEnabled || state.midiverbEnabled
    const eqActive =
      Math.abs(state.eqPreampDb) > 0.0001 || state.eqBands.some((band) => Math.abs(band.gain) > 0.0001)
    const active = this.limiterForceOn || state.tapeEnabled || hardwareActive || eqActive
    this.limiterDry.gain.value = active ? 0 : 1
    this.limiterWet.gain.value = active ? 1 : 0
  }

  // ── Kill / Panic ──

  toggleKillSwitch(): void {
    this._killSwitch = !this._killSwitch
    if (this._killBypass) {
      this._killBypass.gain.value = this._killSwitch ? 0 : 1
    }
  }

  get killSwitch(): boolean {
    return this._killSwitch
  }

  panic(): void {
    this.deckProc?.stopChewTimer()
    this.deckProc?.setChewActive(false)
    this.deckProc?.clearChewLowpass()
    if (this._killBypass) {
      this._killBypass.gain.value = 1
    }
    this._killSwitch = false
  }

  // ── Tape Chew ──

  triggerTapeChew(): void {
    if (this.graphBuilt) {
      this.deckProc.triggerTapeChew()
    }
  }

  // ── Persistence ──

  loadPersistedSettings(): void {
    try {
      const raw = localStorage.getItem('audio-engine-state')
      if (!raw) return
      const saved = JSON.parse(raw)
      const state = this.stateManager.getRawState()

      const savedBands = sanitizeEqBands(saved.eqBands)
      if (savedBands) {
        state.eqBands = savedBands
        if (typeof saved.eqPreset === 'string' && saved.eqPreset in EQ_PRESETS) {
          state.eqPreset = saved.eqPreset as EqPresetName
        }
      } else if (
        typeof saved.eqPreset === 'string' &&
        saved.eqPreset !== 'manual' &&
        EQ_PRESETS[saved.eqPreset as EqPresetName]
      ) {
        state.eqBands = defaultEqBands(EQ_PRESETS[saved.eqPreset as EqPresetName])
        state.eqPreset = saved.eqPreset as EqPresetName
      } else if (Array.isArray(saved.eqGains)) {
        state.eqBands = defaultEqBands(saved.eqGains as number[])
      }
      if (typeof saved.eqPreampDb === 'number' && Number.isFinite(saved.eqPreampDb)) {
        state.eqPreampDb = Math.max(-24, Math.min(24, saved.eqPreampDb))
      }
      if (typeof saved.tapeEnabled === 'boolean') state.tapeEnabled = saved.tapeEnabled
      if (typeof saved.tapeSaturation === 'number')
        state.tapeSaturation = Math.max(0, Math.min(1, saved.tapeSaturation))
      if (saved.cassetteType) state.cassetteType = saved.cassetteType as CassetteType
      if (typeof saved.tapeBias === 'number') state.tapeBias = Math.max(0, Math.min(1, saved.tapeBias))
      if (typeof saved.tapeNoise === 'number') state.tapeNoise = Math.max(0, Math.min(1, saved.tapeNoise))
      if (typeof saved.tapeWow === 'number') state.tapeWow = Math.max(0, Math.min(1, saved.tapeWow))
      if (typeof saved.tapeFlutter === 'number') state.tapeFlutter = Math.max(0, Math.min(1, saved.tapeFlutter))
      if (saved.deckMechanism) state.deckMechanism = saved.deckMechanism as DeckType
      if (typeof saved.tanashinWear === 'number') state.tanashinWear = Math.max(0, Math.min(1, saved.tanashinWear))
      if (typeof saved.dolbyC === 'boolean') state.dolbyC = saved.dolbyC
      if (saved.quality) state.quality = saved.quality as Quality

      if (Array.isArray(saved.patchRoutes)) {
        const nodes = new Set<PatchNodeId>(['input', 'output', 'biscuit', 'dimension', 'spaceEcho', 'midiverb'])
        const seen = new Set<string>()
        const routes: PatchRoute[] = []
        for (const candidate of saved.patchRoutes) {
          if (!candidate || typeof candidate !== 'object') continue
          const route = candidate as Partial<PatchRoute>
          if (
            typeof route.id !== 'string' ||
            !nodes.has(route.from as PatchNodeId) ||
            !nodes.has(route.to as PatchNodeId) ||
            route.from === 'output' ||
            route.to === 'input' ||
            route.from === route.to
          ) {
            continue
          }
          const key = `${route.from}->${route.to}`
          if (seen.has(key)) continue
          seen.add(key)
          routes.push({ id: route.id, from: route.from as PatchNodeId, to: route.to as PatchNodeId })
        }
        state.patchRoutes = routes
      }

      const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback
      const int = (v: unknown, lo: number, hi: number, fallback: number): number =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback

      // Legacy bitcrusher state is reused for migration below, unless it was
      // merely the old fake "quality" preset.
      let legacyBitcrush = saved.bitcrusherEnabled === true
      const legacyQualityBitcrush: Partial<Record<Quality, [number, number]>> = {
        extreme_lobit: [4, 8],
        low: [8, 4],
        medium: [12, 2],
      }
      if (
        legacyBitcrush &&
        typeof saved.bitDepth === 'number' &&
        typeof saved.reduction === 'number' &&
        legacyQualityBitcrush[state.quality]?.[0] === saved.bitDepth &&
        legacyQualityBitcrush[state.quality]?.[1] === saved.reduction
      ) {
        legacyBitcrush = false
      }

      // Boss DC-2W
      if (typeof saved.dimensionCEnabled === 'boolean') state.dimensionCEnabled = saved.dimensionCEnabled
      if (saved.dimensionCVariant === 's' || saved.dimensionCVariant === 'sdd')
        state.dimensionCVariant = saved.dimensionCVariant
      state.dimensionCMode = int(saved.dimensionCMode, 0, 9, state.dimensionCMode)
      state.dimensionCLevel = num(saved.dimensionCLevel, 0, 1, state.dimensionCLevel)
      state.dimensionCDepth = num(saved.dimensionCDepth, 0, 1, state.dimensionCDepth)

      // Roland RE-201
      if (typeof saved.spaceEchoEnabled === 'boolean') state.spaceEchoEnabled = saved.spaceEchoEnabled
      state.spaceEchoMode = int(saved.spaceEchoMode, 1, 12, state.spaceEchoMode)
      state.spaceEchoRate = num(saved.spaceEchoRate, 0, 1, state.spaceEchoRate)
      state.spaceEchoIntensity = num(saved.spaceEchoIntensity, 0, 1, state.spaceEchoIntensity)
      state.spaceEchoBass = num(saved.spaceEchoBass, 0, 1, state.spaceEchoBass)
      state.spaceEchoTreble = num(saved.spaceEchoTreble, 0, 1, state.spaceEchoTreble)
      state.spaceEchoEchoVolume = num(saved.spaceEchoEchoVolume, 0, 1, state.spaceEchoEchoVolume)
      state.spaceEchoReverbVolume = num(saved.spaceEchoReverbVolume, 0, 1, state.spaceEchoReverbVolume)
      state.spaceEchoStereo = num(saved.spaceEchoStereo, 0, 1, state.spaceEchoStereo)

      // Alesis Midiverb II
      if (typeof saved.midiverbEnabled === 'boolean') state.midiverbEnabled = saved.midiverbEnabled
      const savedMode = saved.midiverbMode === 'larp' ? 'algo' : saved.midiverbMode; if (savedMode === 'algo' || savedMode === 'convol') state.midiverbMode = savedMode
      state.midiverbProgram = int(saved.midiverbProgram, 1, 99, state.midiverbProgram)
      state.midiverbInput = num(saved.midiverbInput, 0, 1, state.midiverbInput)
      state.midiverbMix = num(saved.midiverbMix, 0, 1, state.midiverbMix)
      state.midiverbOutput = num(saved.midiverbOutput, 0, 1, state.midiverbOutput)

      // OTO Biscuit
      if (typeof saved.biscuitEnabled === 'boolean') state.biscuitEnabled = saved.biscuitEnabled
      state.biscuitDrive = num(saved.biscuitDrive, 0, 1, state.biscuitDrive)
      state.biscuitClock = num(saved.biscuitClock, 0, 1, state.biscuitClock)
      state.biscuitNaked = num(saved.biscuitNaked, 0, 1, state.biscuitNaked)
      state.biscuitDressed = num(saved.biscuitDressed, 0, 1, state.biscuitDressed)
      state.biscuitFreq = num(saved.biscuitFreq, 0, 1, state.biscuitFreq)
      state.biscuitQ = num(saved.biscuitQ, 0, 1, state.biscuitQ)
      if (saved.biscuitFilter === 'lp' || saved.biscuitFilter === 'bp' || saved.biscuitFilter === 'hp')
        state.biscuitFilter = saved.biscuitFilter
      state.biscuitBits = int(saved.biscuitBits, 0, 255, state.biscuitBits)
      state.biscuitInvert = int(saved.biscuitInvert, 0, 255, state.biscuitInvert)
      if (['wave', 'delay', 'pitch', 'step'].includes(saved.biscuitBrain))
        state.biscuitBrain = saved.biscuitBrain as BiscuitBrain
      if (typeof saved.biscuitBrainOn === 'boolean') state.biscuitBrainOn = saved.biscuitBrainOn
      state.biscuitBrainAmount = num(saved.biscuitBrainAmount, 0, 1, state.biscuitBrainAmount)
      state.biscuitBrainRate = num(saved.biscuitBrainRate, 0, 1, state.biscuitBrainRate)

      // Migration from the old generic effects, applied once when the new
      // device keys are not present in storage.
      if (saved.dimensionCEnabled === undefined && typeof saved.chorusEnabled === 'boolean') {
        state.dimensionCEnabled = saved.chorusEnabled
        state.dimensionCDepth = num(saved.chorusDepth, 0, 1, state.dimensionCDepth)
        state.dimensionCLevel = num(saved.chorusMix, 0.2, 1, state.dimensionCLevel)
      }
      if (saved.spaceEchoEnabled === undefined && typeof saved.delayEnabled === 'boolean') {
        state.spaceEchoEnabled = saved.delayEnabled
        state.spaceEchoRate = 1 - num(saved.delayTime, 0, 1, 0.55)
        state.spaceEchoIntensity = num(saved.delayFeedback, 0, 1, state.spaceEchoIntensity)
        state.spaceEchoEchoVolume = num(saved.delayMix, 0, 1, state.spaceEchoEchoVolume)
      }
      if (saved.midiverbEnabled === undefined && typeof saved.reverbEnabled === 'boolean') {
        state.midiverbEnabled = saved.reverbEnabled
        state.midiverbMix = num(saved.reverbMix, 0, 1, state.midiverbMix)
      }
      if (saved.biscuitEnabled === undefined && legacyBitcrush) {
        state.biscuitEnabled = true
        const bits = int(saved.bitDepth, 1, 8, 8)
        state.biscuitBits = (1 << bits) - 1
        state.biscuitClock = num(1 - (int(saved.reduction, 1, 64, 2) - 1) / 32, 0.08, 1, 0.9)
      }
      if (saved.normalizationMode === 'standard' || saved.normalizationMode === 'off') {
        state.normalizationMode = saved.normalizationMode
      } else if (saved.normalizationMode === 'loud') {
        state.normalizationMode = 'standard'
      } else if (typeof saved.normalizationEnabled === 'boolean') {
        // Migrate legacy boolean setting
        state.normalizationMode = saved.normalizationEnabled ? 'standard' : 'off'
      }
    } catch (e) {
      console.warn('Failed to load persisted audio engine settings:', e)
    }
  }

  private setField(name: string, val: boolean | number | string): void {
    const spec = SETTER_SPECS[name]
    const raw = this.stateManager.getRawState()
    if (spec.clamp === 'boolean') {
      ;(raw as Record<string, unknown>)[spec.key] = Boolean(val)
    } else if (spec.clamp) {
      let v = Math.max(spec.clamp[0], Math.min(spec.clamp[1], val as number))
      if (spec.round) v = Math.round(v)
      ;(raw as Record<string, unknown>)[spec.key] = v
    } else {
      ;(raw as Record<string, unknown>)[spec.key] = val
    }
    const procs = Array.isArray(spec.proc) ? spec.proc : [spec.proc]
    if (this.graphBuilt) {
      for (const p of procs) {
        ;(this as unknown as { [k: string]: { sync(raw: unknown): void } })[p].sync(raw)
      }
    }
    this.emit()
  }

  private syncAll(): void {
    const raw = this.stateManager.getRawState()
    this.eqProc.sync(raw)
    this.deckProc.sync(raw)
    this.tapeProc.sync(raw)
    this.biscuitProc.sync(raw)
    this.dimensionProc.sync(raw)
    this.spaceEchoProc.sync(raw)
    this.midiverbProc.sync(raw)
    this.updateLimiterRouting()
  }
}

let instance: AudioEngine | null = null

export function getAudioEngine(): AudioEngine {
  if (!instance) instance = new AudioEngine()
  return instance
}
