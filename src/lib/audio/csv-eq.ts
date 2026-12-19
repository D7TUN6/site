import type { EqBand } from './types.js'
import { EQ_BAND_COUNT } from './types.js'

export type ParsedEq = {
  bands: EqBand[]
  preampDb: number
}

const MIN_FREQ = 20
const MAX_FREQ = 20000
const MAX_GAIN = 24
const MAX_PREAMP = 24

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

// Q for a peaking band whose bandwidth is `octaves` wide: Q = sqrt(2^BW) / (2^BW - 1).
function qForSpacing(octaves: number): number {
  if (!Number.isFinite(octaves) || octaves <= 0) return 0.707
  const bw = Math.pow(2, octaves)
  return clamp(Math.sqrt(bw) / (bw - 1), 0.5, 8)
}

function bandType(index: number, count: number): EqBand['type'] {
  if (count === 1) return 'peaking'
  if (index === 0) return 'lowshelf'
  if (index === count - 1) return 'highshelf'
  return 'peaking'
}

function bandsFromPoints(points: Array<{ freq: number; gain: number }>): EqBand[] {
  let freqs: number[]
  let gains: number[]
  if (points.length <= EQ_BAND_COUNT) {
    freqs = points.map((p) => p.freq)
    gains = points.map((p) => p.gain)
  } else {
    const lo = Math.log(points[0].freq)
    const hi = Math.log(points[points.length - 1].freq)
    freqs = []
    gains = []
    for (let i = 0; i < EQ_BAND_COUNT; i++) {
      const f = Math.exp(lo + ((hi - lo) * i) / (EQ_BAND_COUNT - 1))
      freqs.push(f)
      gains.push(interpolateGain(points, f))
    }
  }
  let spacingSum = 0
  let spacingCount = 0
  for (let i = 1; i < freqs.length; i++) {
    const oct = Math.log2(freqs[i] / freqs[i - 1])
    if (oct > 0) {
      spacingSum += oct
      spacingCount++
    }
  }
  const q = spacingCount > 0 ? qForSpacing(spacingSum / spacingCount) : 0.707
  return freqs.map((freq, i) => {
    const type = bandType(i, freqs.length)
    return {
      type,
      frequency: Math.round(clamp(freq, MIN_FREQ, MAX_FREQ)),
      gain: round1(clamp(gains[i], -MAX_GAIN, MAX_GAIN)),
      q: type === 'peaking' ? Math.round(q * 1000) / 1000 : 0.707,
    }
  })
}

function interpolateGain(points: Array<{ freq: number; gain: number }>, freq: number): number {
  if (freq <= points[0].freq) return points[0].gain
  const last = points[points.length - 1]
  if (freq >= last.freq) return last.gain
  for (let i = 1; i < points.length; i++) {
    if (freq <= points[i].freq) {
      const a = points[i - 1]
      const b = points[i]
      const t = (Math.log(freq) - Math.log(a.freq)) / (Math.log(b.freq) - Math.log(a.freq))
      return a.gain + (b.gain - a.gain) * t
    }
  }
  return last.gain
}

const PARAMETRIC_TYPES: Record<string, EqBand['type']> = {
  PK: 'peaking',
  PEAK: 'peaking',
  BP: 'peaking',
  LS: 'lowshelf',
  LSC: 'lowshelf',
  HS: 'highshelf',
  HSC: 'highshelf',
}

function parseParametricLine(line: string): EqBand | null {
  const head = line.match(/filter\s*\d+\s*:\s*(on|off)?\s*([a-z]{2,4})?/i)
  if (!head) return null
  if (head[1]?.toLowerCase() === 'off') return null
  const fc = line.match(/fc\s*([0-9]+(?:\.[0-9]+)?)\s*hz/i)
  const gainM = line.match(/gain\s*(-?[0-9]+(?:\.[0-9]+)?)/i)
  const qM = line.match(/\bq\s*([0-9]+(?:\.[0-9]+)?)/i)
  if (!fc || !gainM) return null
  const typeToken = (head[2] ?? 'PK').toUpperCase()
  return {
    type: PARAMETRIC_TYPES[typeToken] ?? 'peaking',
    frequency: Math.round(clamp(Number(fc[1]), MIN_FREQ, MAX_FREQ)),
    gain: round1(clamp(Number(gainM[1]), -MAX_GAIN, MAX_GAIN)),
    q: clamp(qM ? Number(qM[1]) : 0.707, 0.05, 10),
  }
}

// Parses a Wavelet / squig.link style EQ export:
// - curve CSV/TXT rows "frequency,gain" (any extra columns ignored; the
//   gain column is the one named like gain, else the first numeric column
//   after frequency), resampled log-wise to at most 31 bands
// - parametric profiles ("Filter 1: ON PK Fc 1000 Hz Gain 3 dB Q 1.41")
// - a "Preamp: -6.8 dB" line anywhere (comments included)
export function parseEqCsv(text: string): ParsedEq {
  let preampDb = 0
  const parametric: EqBand[] = []
  const points: Array<{ freq: number; gain: number }> = []
  let freqIdx = 0
  let gainIdx = 1

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const preampM = trimmed.match(/preamp(?:\s*gain)?\s*[:=]?\s*(-?[0-9]+(?:\.[0-9]+)?)/i)
    if (preampM) preampDb = clamp(Number(preampM[1]), -MAX_PREAMP, MAX_PREAMP)
    const line = trimmed.replace(/^#+\s*/, '')
    if (!line) continue

    const paramBand = parseParametricLine(line)
    if (paramBand) {
      parametric.push(paramBand)
      continue
    }

    const cols = line.split(/[,;\t]/).map((c) => c.trim())
    const lower = cols.map((c) => c.toLowerCase())
    const headerFreq = lower.findIndex((c) => c.includes('freq'))
    if (headerFreq >= 0) {
      freqIdx = headerFreq
      const g = lower.findIndex((c, i) => i !== headerFreq && c.includes('gain'))
      gainIdx = g >= 0 ? g : headerFreq === 0 ? 1 : 0
      continue
    }
    if (cols.length <= Math.max(freqIdx, gainIdx)) continue
    const freq = Number(cols[freqIdx])
    const gain = Number(cols[gainIdx])
    if (!Number.isFinite(freq) || !Number.isFinite(gain) || freq <= 0) continue
    points.push({ freq: clamp(freq, MIN_FREQ, MAX_FREQ), gain })
  }

  if (parametric.length > 0) {
    parametric.sort((a, b) => a.frequency - b.frequency)
    return { bands: parametric.slice(0, EQ_BAND_COUNT), preampDb: round1(preampDb) }
  }

  points.sort((a, b) => a.freq - b.freq)
  const deduped: Array<{ freq: number; gain: number }> = []
  for (const p of points) {
    const prev = deduped[deduped.length - 1]
    if (prev && prev.freq === p.freq) deduped[deduped.length - 1] = p
    else deduped.push(p)
  }
  if (deduped.length < 2) {
    throw new Error('No EQ curve data found (expected frequency,gain CSV rows)')
  }
  return { bands: bandsFromPoints(deduped), preampDb: round1(preampDb) }
}
