export type EqBand = {
  type: 'peaking' | 'lowshelf' | 'highshelf'
  frequency: number
  gain: number
  q: number
}

export const EQ_BAND_COUNT = 31

export type EqPresetName =
  | 'techno'
  | 'enhanced-bass'
  | 'enhanced-bass-treble'
  | 'enhanced-treble'
  | 'laptop-speakers'
  | 'live'
  | 'large-hall'
  | 'd7tun6-low-mid-scoop'
  | 'manual'

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
export const EQ_TYPES: BiquadFilterType[] = [
  'lowshelf',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'peaking',
  'highshelf',
]

export const EQ_PRESETS: Record<EqPresetName, number[]> = {
  techno: [6, 4, 6, -2, -4, -2, 0, 3, 5, 6],
  'enhanced-bass': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'enhanced-bass-treble': [6, 4, 2, 0, 0, 0, 2, 4, 6, 8],
  'enhanced-treble': [-4, -2, 0, 0, 0, 2, 4, 6, 8, 10],
  'laptop-speakers': [-12, -10, -8, -4, 2, 6, 4, 0, -4, -8],
  live: [0, 0, 1, 2, 3, 3, 2, 2, 1, 0],
  'large-hall': [0, 0, 0, 0, 0, 0, 0, -2, -4, -6],
  'd7tun6-low-mid-scoop': [0, 5, 4, -0.5, 0, 2, 4.5, 4.5, 6, 0],
  manual: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
}

export function defaultEqBands(gains: number[] = EQ_FREQUENCIES.map(() => 0)): EqBand[] {
  return EQ_FREQUENCIES.map((frequency, i) => ({
    type: EQ_TYPES[i] as EqBand['type'],
    frequency,
    gain: Number.isFinite(gains[i]) ? Math.max(-40, Math.min(40, gains[i])) : 0,
    q: 0.707,
  }))
}

export function sanitizeEqBands(input: unknown): EqBand[] | null {
  if (!Array.isArray(input) || input.length === 0) return null
  const bands: EqBand[] = []
  for (const candidate of input.slice(0, EQ_BAND_COUNT)) {
    if (!candidate || typeof candidate !== 'object') continue
    const b = candidate as Partial<EqBand>
    if (typeof b.frequency !== 'number' || !Number.isFinite(b.frequency)) continue
    const type = b.type === 'lowshelf' || b.type === 'highshelf' || b.type === 'peaking' ? b.type : 'peaking'
    bands.push({
      type,
      frequency: Math.max(20, Math.min(20000, b.frequency)),
      gain: typeof b.gain === 'number' && Number.isFinite(b.gain) ? Math.max(-40, Math.min(40, b.gain)) : 0,
      q: typeof b.q === 'number' && Number.isFinite(b.q) ? Math.max(0.05, Math.min(10, b.q)) : 0.707,
    })
  }
  if (bands.length === 0) return null
  bands.sort((a, b) => a.frequency - b.frequency)
  return bands
}

export type Quality = 'extreme_lobit' | 'low' | 'medium' | 'high' | 'superb'

export type DimensionCVariant = 's' | 'sdd'

export type BiscuitFilterMode = 'lp' | 'bp' | 'hp'

export type BiscuitBrain = 'wave' | 'delay' | 'pitch' | 'step'

export type CassetteType = 'type_i' | 'type_ii' | 'type_iii' | 'type_iv'

export type DeckType = 'chinese_walkman' | 'tanashin' | 'technics' | 'nakamichi'

export type PatchNodeId = 'input' | 'output' | 'biscuit' | 'dimension' | 'spaceEcho' | 'midiverb'

/**
 * algo   clean-room algorithmic model of the hardware programs
 * convol measured hardware impulse responses for the selected program
 */
export type MidiverbMode = 'algo' | 'convol'

export type PatchRoute = {
  id: string
  from: PatchNodeId
  to: PatchNodeId
}

export type CassetteEqSpec = {
  highpass: number
  lowshelfFreq: number
  lowshelfGain: number
  peakFreq: number
  peakGain: number
  peakQ: number
  lowpassFreq: number
}

export const CASSETTE_PRESETS: Record<CassetteType, CassetteEqSpec> = {
  type_i: {
    highpass: 40,
    lowshelfFreq: 100,
    lowshelfGain: 2,
    peakFreq: 2500,
    peakGain: -1,
    peakQ: 1,
    lowpassFreq: 14000,
  },
  type_ii: {
    highpass: 30,
    lowshelfFreq: 80,
    lowshelfGain: 1,
    peakFreq: 3000,
    peakGain: 0.5,
    peakQ: 0.8,
    lowpassFreq: 16000,
  },
  type_iii: {
    highpass: 30,
    lowshelfFreq: 90,
    lowshelfGain: 1.5,
    peakFreq: 2000,
    peakGain: 2,
    peakQ: 0.7,
    lowpassFreq: 16000,
  },
  type_iv: {
    highpass: 20,
    lowshelfFreq: 60,
    lowshelfGain: 0,
    peakFreq: 3500,
    peakGain: 1,
    peakQ: 0.9,
    lowpassFreq: 18000,
  },
}

export type AudioEngineState = {
  eqBands: EqBand[]
  eqPreampDb: number
  eqPreset: EqPresetName
  tapeEnabled: boolean
  tapeSaturation: number
  cassetteType: CassetteType
  tapeBias: number
  tapeNoise: number
  tapeWow: number
  tapeFlutter: number
  deckMechanism: DeckType
  tanashinWear: number
  dolbyC: boolean
  reverbEnabled: boolean
  reverbMix: number
  quality: Quality
  bitcrusherEnabled: boolean
  bitDepth: number
  reduction: number
  combEnabled: boolean
  combDelayMs: number
  combResonance: number
  chorusEnabled: boolean
  chorusRate: number
  chorusDepth: number
  chorusMix: number
  delayEnabled: boolean
  delayTime: number
  delayFeedback: number
  delayMix: number
  normalizationMode: 'standard' | 'off'

  // Patchable hardware rack routing
  patchRoutes: PatchRoute[]

  // Boss DC-2W Dimension C
  dimensionCEnabled: boolean
  dimensionCVariant: DimensionCVariant
  dimensionCMode: number
  dimensionCLevel: number
  dimensionCDepth: number

  // Roland RE-201 Space Echo
  spaceEchoEnabled: boolean
  spaceEchoMode: number
  spaceEchoRate: number
  spaceEchoIntensity: number
  spaceEchoBass: number
  spaceEchoTreble: number
  spaceEchoEchoVolume: number
  spaceEchoReverbVolume: number
  spaceEchoStereo: number

  // Alesis Midiverb II
  midiverbEnabled: boolean
  midiverbMode: MidiverbMode
  midiverbProgram: number
  midiverbInput: number
  midiverbMix: number
  midiverbOutput: number

  // OTO Biscuit
  biscuitEnabled: boolean
  biscuitDrive: number
  biscuitClock: number
  biscuitNaked: number
  biscuitDressed: number
  biscuitFreq: number
  biscuitQ: number
  biscuitFilter: BiscuitFilterMode
  biscuitBits: number
  biscuitInvert: number
  biscuitBrain: BiscuitBrain
  biscuitBrainOn: boolean
  biscuitBrainAmount: number
  biscuitBrainRate: number
}

export function makeTapeCurve(k: number, _range: number = 1): Float32Array<ArrayBuffer> {
  const n = 256
  const curve = new Float32Array(n) as Float32Array<ArrayBuffer>
  const norm = k > 1e-6 ? Math.tanh(k) : 1
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    curve[i] = k > 1e-6 ? Math.tanh(k * x) / norm : x
  }
  return curve
}

export function generateImpulseResponse(ctx: AudioContext, duration: number, decay: number): AudioBuffer {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * duration)
  const buffer = ctx.createBuffer(2, len, sr)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, decay * 3)
      data[i] = (Math.random() * 2 - 1) * env
    }
  }
  return buffer
}

export function generatePinkNoise(ctx: AudioContext, duration: number): AudioBuffer {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * duration)
  const buffer = ctx.createBuffer(2, len, sr)
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + white * 0.0555179
      b1 = 0.99332 * b1 + white * 0.0750759
      b2 = 0.969 * b2 + white * 0.153852
      b3 = 0.8665 * b3 + white * 0.3104856
      b4 = 0.55 * b4 + white * 0.5329522
      b5 = -0.7616 * b5 - white * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11
      b6 = white * 0.115926
    }
  }
  return buffer
}
