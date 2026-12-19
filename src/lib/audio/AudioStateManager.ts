import type { AudioEngineState, PatchRoute } from './types.js'
import { defaultEqBands } from './types.js'

/** The factory signal path: four units in fixed-chain order. */
export const DEFAULT_PATCH_ROUTES: PatchRoute[] = [
  { id: 'patch-input-biscuit', from: 'input', to: 'biscuit' },
  { id: 'patch-biscuit-dimension', from: 'biscuit', to: 'dimension' },
  { id: 'patch-dimension-spaceEcho', from: 'dimension', to: 'spaceEcho' },
  { id: 'patch-spaceEcho-midiverb', from: 'spaceEcho', to: 'midiverb' },
  { id: 'patch-midiverb-output', from: 'midiverb', to: 'output' },
]

const DEFAULT_STATE: AudioEngineState = {
  eqBands: defaultEqBands(),
  eqPreampDb: 0,
  eqPreset: 'manual',
  tapeEnabled: false,
  tapeSaturation: 0.5,
  cassetteType: 'type_ii',
  tapeBias: 0.5,
  tapeNoise: 0.3,
  tapeWow: 0.5,
  tapeFlutter: 0.5,
  deckMechanism: 'technics',
  tanashinWear: 0,
  dolbyC: false,
  reverbEnabled: false,
  reverbMix: 0.3,
  quality: 'medium',
  bitcrusherEnabled: false,
  bitDepth: 8,
  reduction: 2,
  combEnabled: false,
  combDelayMs: 3,
  combResonance: 0.5,
  chorusEnabled: false,
  chorusRate: 1,
  chorusDepth: 0.5,
  chorusMix: 0.5,
  delayEnabled: false,
  delayTime: 0.3,
  delayFeedback: 0.4,
  delayMix: 0.5,
  normalizationMode: 'standard',
  patchRoutes: DEFAULT_PATCH_ROUTES,
  dimensionCEnabled: false,
  dimensionCVariant: 's',
  dimensionCMode: 0,
  dimensionCLevel: 0.72,
  dimensionCDepth: 0.5,
  spaceEchoEnabled: false,
  spaceEchoMode: 1,
  spaceEchoRate: 0.45,
  spaceEchoIntensity: 0.35,
  spaceEchoBass: 0.5,
  spaceEchoTreble: 0.5,
  spaceEchoEchoVolume: 0.55,
  spaceEchoReverbVolume: 0.35,
  spaceEchoStereo: 0.7,
  midiverbEnabled: false,
  midiverbMode: 'algo',
  midiverbProgram: 16,
  midiverbInput: 0.7,
  midiverbMix: 0.32,
  midiverbOutput: 0.75,
  biscuitEnabled: false,
  biscuitDrive: 0.35,
  biscuitClock: 0.62,
  biscuitNaked: 0.4,
  biscuitDressed: 0.85,
  biscuitFreq: 0.6,
  biscuitQ: 0.32,
  biscuitFilter: 'lp',
  biscuitBits: 255,
  biscuitInvert: 0,
  biscuitBrain: 'wave',
  biscuitBrainOn: false,
  biscuitBrainAmount: 0.5,
  biscuitBrainRate: 0.4,
}

export class AudioStateManager {
  private _state: AudioEngineState = { ...DEFAULT_STATE }
  private _listeners: Set<(state: AudioEngineState) => void> = new Set()
  private _saveTimer: ReturnType<typeof setTimeout> | null = null

  get state(): Readonly<AudioEngineState> {
    return this._state
  }

  subscribe(fn: (state: AudioEngineState) => void): () => void {
    this._listeners.add(fn)
    fn({ ...this._state })
    return () => this._listeners.delete(fn)
  }

  emit(): void {
    const s = { ...this._state }
    for (const fn of this._listeners) fn(s)
  }

  persist(): void {
    if (this._saveTimer) clearTimeout(this._saveTimer)
    this._saveTimer = setTimeout(() => {
      try {
        localStorage.setItem('audio-engine-state', JSON.stringify(this._state))
      } catch {
        console.warn('Failed to persist audio engine state')
      }
    }, 300)
  }

  reset(): void {
    this._state = { ...DEFAULT_STATE }
    this._listeners.clear()
  }

  getRawState(): AudioEngineState {
    return this._state
  }
}
