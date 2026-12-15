/**
 * Convolution responses for the Alesis Midiverb II.
 *
 * The captures exist for the reverb, gate, reverse, delay and EFX banks
 * (programs 1-49 and 90-99). Flanger and chorus programs 50-89 have no
 * response yet; callers fall back to the algorithmic engine for those.
 * Program 95's capture is effectively silent, so it falls back as well.
 */
const AVAILABLE = new Set<number>([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
  11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30,
  31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
  41, 42, 43, 44, 45, 46, 47, 48, 49,
  90, 91, 92, 93, 94, 96, 97, 98, 99,
])

/**
 * Level trim per captured program. The responses were deconvolved from the
 * hardware at an arbitrary capture level, so each one is scaled to the
 * algorithmic engine's level for the same input. Measured with a pink-noise
 * burst, RMS-matched over three seconds so music-weighting is preserved.
 */
const GAIN: Record<number, number> = {
  1: 0.2221, 2: 0.1498, 3: 0.0892, 4: 0.0628, 5: 0.0821,
  6: 0.0640, 7: 0.0646, 8: 0.0500, 9: 0.1319, 10: 0.1052,
  11: 0.1126, 12: 0.0688, 13: 0.0611, 14: 0.0933, 15: 0.0983,
  16: 0.0926, 17: 0.0670, 18: 0.0686, 19: 0.1019, 20: 0.0760,
  21: 0.0793, 22: 0.0751, 23: 0.0756, 24: 0.0781, 25: 0.0803,
  26: 0.0690, 27: 0.0789, 28: 0.0734, 29: 0.0579, 30: 0.0824,
  31: 0.0721, 32: 0.0757, 33: 0.0927, 34: 0.0847, 35: 0.2314,
  36: 0.1219, 37: 0.1014, 38: 0.1992, 39: 0.2577, 40: 0.1226,
  41: 0.1403, 42: 0.1273, 43: 0.1404, 44: 0.1267, 45: 0.1243,
  46: 0.1444, 47: 0.1326, 48: 0.1185, 49: 0.1077, 90: 0.0755,
  91: 0.0706, 92: 0.0834, 93: 0.0757, 94: 0.1276, 96: 0.1180,
  97: 0.0679, 98: 0.0714, 99: 0.0755,
}

export function midiverbIrAvailable(program: number): boolean {
  return AVAILABLE.has(program)
}

export function midiverbIrGain(program: number): number {
  return GAIN[program] ?? 1
}

export function midiverbIrUrl(program: number): string | null {
  if (!AVAILABLE.has(program)) return null
  return `/midiverb-irs/${String(program).padStart(2, '0')}.wav`
}
