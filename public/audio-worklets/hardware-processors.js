/* eslint-disable */
/**
 * Hardware-inspired AudioWorklet processors for the d7tun6 player.
 *
 * Three devices live here so the audio thread only has to load one module:
 *   dimension-c-processor  Boss DC-2W / Roland SDD-320 style BBD ensemble
 *   space-echo-processor   Roland RE-201 Space Echo with stereo tape + spring
 *   biscuit-processor      OTO Biscuit style 8-bit destroyer + analogue filter
 *
 * All parameters arrive through port messages. The UI sends a small object;
 * each processor smooths values per block so knob drags do not click.
 */

const TWO_PI = Math.PI * 2

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x)

function onePoleCoef(hz, sr) {
  return 1 - Math.exp((-TWO_PI * Math.max(1, hz)) / sr)
}

function tanhNorm(x, drive = 1) {
  return Math.tanh(x * drive) / Math.tanh(drive)
}

class DelayLine {
  constructor(maxSeconds, sr) {
    this.size = Math.ceil(maxSeconds * sr) + 8
    this.buf = new Float32Array(this.size)
    this.w = 0
  }
  write(x) {
    this.buf[this.w] = x
    this.w = (this.w + 1) % this.size
  }
  read(delaySamples) {
    // x[n] was just written at w-1, so the requested sample is delaySamples
    // before that. (The previous version read from w, one sample too early,
    // which turned the 16 us stereo mux into an advance.)
    let r = this.w - 1 - delaySamples
    while (r < 0) r += this.size
    while (r >= this.size) r -= this.size
    const i = Math.floor(r)
    const f = r - i
    const a = this.buf[i]
    const b = this.buf[i + 1 < this.size ? i + 1 : 0]
    return a + (b - a) * f
  }
  clear() {
    this.buf.fill(0)
    this.w = 0
  }
}

class OnePole {
  constructor() {
    this.z = 0
  }
  lp(x, c) {
    this.z += c * (x - this.z)
    return this.z
  }
  hp(x, c) {
    this.z += c * (x - this.z)
    return x - this.z
  }
  clear() {
    this.z = 0
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Dimension C
   ──────────────────────────────────────────────────────────────────────────── */

const DC_MODES = [
  { rate: 0.23, depth: 0.55, base: 12.4 },
  { rate: 0.31, depth: 0.74, base: 12.9 },
  { rate: 0.43, depth: 0.9, base: 12.1 },
  { rate: 0.56, depth: 1.0, base: 13.3 },
  { rate: 0.27, depth: 1.04, base: 12.6 },
  { rate: 0.36, depth: 0.96, base: 12.2 },
  { rate: 0.49, depth: 1.08, base: 12.8 },
  { rate: 0.39, depth: 1.02, base: 13.1 },
  { rate: 0.51, depth: 0.94, base: 13.5 },
  { rate: 0.62, depth: 1.12, base: 12.0 },
]

class DimensionCProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.target = {
      enabled: false,
      variant: 's',
      mode: 0,
      level: 0.72,
      depth: 0.5,
    }
    this.s = { level: 0.72, depth: 0.5 }
    this.phase = 0
    this.preLpL = new OnePole()
    this.preLpR = new OnePole()
    this.deLpL = new OnePole()
    this.deLpR = new OnePole()
    this.bbdLpL = new OnePole()
    this.bbdLpR = new OnePole()
    this.dlL = new DelayLine(0.06, sampleRate)
    this.dlR = new DelayLine(0.06, sampleRate)
    this.envL = 0
    this.envR = 0
    this.hiss = 0
    this.port.onmessage = (e) => Object.assign(this.target, e.data || {})
  }

  update() {
    const t = this.target
    this.s.level += (t.level - this.s.level) * 0.12
    this.s.depth += (t.depth - this.s.depth) * 0.12
    const mode = DC_MODES[clamp(t.mode | 0, 0, 9)] || DC_MODES[0]
    const sdd = t.variant === 'sdd'
    this.rate = mode.rate * (sdd ? 0.86 : 1)
    this.baseMs = mode.base + (sdd ? 1.3 : 0)
    this.depthMs = mode.depth * (sdd ? 2.1 : 3.0) * (0.35 + this.s.depth * 1.3)
    this.preHz = sdd ? 2600 : 1900
    this.preAmt = sdd ? 0.55 : 0.4
    this.bbdHz = sdd ? 8200 : 6400
    this.deAmt = sdd ? 0.32 : 0.4
    this.preCoef = onePoleCoef(this.preHz, sampleRate)
    this.bbdCoef = onePoleCoef(this.bbdHz, sampleRate)
    this.level = this.s.level
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const out = outputs[0]
    if (!out || out.length === 0) return true
    const outL = out[0]
    const outR = out.length > 1 ? out[1] : out[0]
    const inL = input && input[0] ? input[0] : null
    const inR = input && input.length > 1 ? input[1] : inL
    const n = outL.length
    this.update()

    for (let i = 0; i < n; i++) {
      const dry = inL ? (inL[i] + (inR ? inR[i] : inL[i])) * 0.5 : 0
      // Pre-emphasis feeding the BBD, then a compander to keep the bucket
      // brigade noise floor under control.
      const pre = dry + this.preAmt * this.preLpL.hp(dry, this.preCoef)
      this.preLpR.lp(pre, this.preCoef)
      const env = Math.abs(pre)
      this.envL += (env > this.envL ? 0.02 : 0.0009) * (env - this.envL)
      const comp = tanhNorm(pre * (1 / (0.28 + this.envL * 0.9)), 1.35) * 0.92

      this.phase += this.rate / sampleRate
      if (this.phase >= 1) this.phase -= 1
      const ph = this.phase * TWO_PI
      const modL = Math.sin(ph)
      const modR = Math.sin(ph + Math.PI)

      const dL = ((this.baseMs + modL * this.depthMs) * 0.001 * sampleRate) | 0
      const dR = ((this.baseMs + modR * this.depthMs) * 0.001 * sampleRate) | 0
      this.dlL.write(comp)
      this.dlR.write(comp)
      let wetL = this.dlL.read(Math.max(2, dL))
      let wetR = this.dlR.read(Math.max(2, dR))
      wetL = this.bbdLpL.lp(wetL, this.bbdCoef)
      wetR = this.bbdLpR.lp(wetR, this.bbdCoef)

      // De-emphasis + expansion after the delay line.
      wetL = wetL + this.deAmt * this.deLpL.hp(wetL, 0.18)
      wetR = wetR + this.deAmt * this.deLpR.hp(wetR, 0.18)
      wetL = Math.asinh(wetL * 2.2) / Math.asinh(2.2)
      wetR = Math.asinh(wetR * 2.2) / Math.asinh(2.2)

      this.hiss = this.hiss * 0.995 + (Math.random() * 2 - 1) * 0.00002
      const l = (dry * 0.72 + wetL * 0.82 + this.hiss) * this.level
      const r = (dry * 0.72 - wetR * 0.82 - this.hiss) * this.level
      outL[i] = Math.max(-1, Math.min(1, l))
      if (outR !== outL) outR[i] = Math.max(-1, Math.min(1, r))
    }
    return true
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Space Echo
   ──────────────────────────────────────────────────────────────────────────── */

// 1..12: head mask (bit0 = head 1) and whether the spring tank is in circuit.
const RE201_MODES = [
  { heads: 0b001, reverb: false }, // 1  H1
  { heads: 0b010, reverb: false }, // 2  H2
  { heads: 0b100, reverb: false }, // 3  H3
  { heads: 0b110, reverb: false }, // 4  H2+H3
  { heads: 0b001, reverb: true }, // 5  H1 + R
  { heads: 0b010, reverb: true }, // 6  H2 + R
  { heads: 0b100, reverb: true }, // 7  H3 + R
  { heads: 0b011, reverb: true }, // 8  H1+H2 + R
  { heads: 0b110, reverb: true }, // 9  H2+H3 + R
  { heads: 0b101, reverb: true }, // 10 H1+H3 + R
  { heads: 0b111, reverb: true }, // 11 H1+H2+H3 + R
  { heads: 0b000, reverb: true }, // 12 R only
]

class SpringTank {
  constructor(sr, offset) {
    this.sr = sr
    this.offset = offset
    const c = (ms) => Math.ceil((ms * offset * sr) / 1000) + 2
    this.combLens = [29.7, 37.1, 41.1, 43.7].map(c)
    this.combs = this.combLens.map((len) => new DelayLine(len / sr + 0.05, sr))
    this.combDamp = this.combLens.map(() => new OnePole())
    this.apLens = [5.0, 1.7].map(c)
    this.aps = this.apLens.map((len) => new DelayLine(len / sr + 0.02, sr))
    this.feedback = 0.72
    this.dampCoef = onePoleCoef(3200, sr)
    this.hp = new OnePole()
    this.hpCoef = onePoleCoef(240, sr)
  }
  process(x) {
    let sum = 0
    for (let i = 0; i < this.combs.length; i++) {
      const d = this.combs[i].read(this.combLens[i])
      const damped = this.combDamp[i].lp(d, this.dampCoef)
      this.combs[i].write(x * 0.32 + damped * this.feedback)
      sum += d
    }
    let y = sum * 0.25
    for (let i = 0; i < this.aps.length; i++) {
      const d = this.aps[i].read(this.apLens[i])
      const out = -y * 0.62 + d
      this.aps[i].write(y + d * 0.62)
      y = out
    }
    y = this.hp.hp(y, this.hpCoef)
    return y * 0.55
  }
}

class SpaceEchoProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.target = {
      enabled: false,
      mode: 1,
      rate: 0.45,
      intensity: 0.35,
      bass: 0.5,
      treble: 0.5,
      echoVolume: 0.55,
      reverbVolume: 0.35,
      stereo: 0.7,
    }
    this.s = {
      rate: 0.45,
      intensity: 0.35,
      bass: 0.5,
      treble: 0.5,
      echoVolume: 0.55,
      reverbVolume: 0.35,
      stereo: 0.7,
    }
    this.tapeL = new DelayLine(1.45, sampleRate)
    this.tapeR = new DelayLine(1.45, sampleRate)
    this.wowPhase = 0
    this.flutterPhase = 0
    this.tapeLpL = new OnePole()
    this.tapeLpR = new OnePole()
    this.tapeHpL = new OnePole()
    this.tapeHpR = new OnePole()
    this.fbLpL = new OnePole()
    this.fbLpR = new OnePole()
    this.bassLpL = new OnePole()
    this.bassLpR = new OnePole()
    this.trebleLpL = new OnePole()
    this.trebleLpR = new OnePole()
    this.springL = new SpringTank(sampleRate, 1.0)
    this.springR = new SpringTank(sampleRate, 1.037)
    this.port.onmessage = (e) => Object.assign(this.target, e.data || {})
  }

  update() {
    const t = this.target
    for (const k of Object.keys(this.s)) this.s[k] += (t[k] - this.s[k]) * 0.1
    const mode = RE201_MODES[clamp((t.mode | 0) - 1, 0, 11)] || RE201_MODES[0]
    this.heads = mode.heads
    this.useSpring = mode.reverb
    this.base = 0.075 + (1 - this.s.rate) * 0.34
    this.d1 = this.base
    this.d2 = this.base * 1.72
    this.d3 = this.base * 2.58
    this.intensity = this.s.intensity * 0.985
    this.echoVol = this.s.echoVolume
    this.revVol = this.s.reverbVolume
    this.stereo = this.s.stereo
    this.bass = (this.s.bass - 0.5) * 2
    this.treble = (this.s.treble - 0.5) * 2
    this.tapeLpCoef = onePoleCoef(3800 + this.s.rate * 4200, sampleRate)
    this.fbLpCoef = onePoleCoef(5200, sampleRate)
    this.fbHpCoef = onePoleCoef(80, sampleRate)
    this.bassCoef = onePoleCoef(260, sampleRate)
    this.trebleCoef = onePoleCoef(3100, sampleRate)
  }

  readTape(line, delaySec, mod) {
    const smp = (delaySec + mod) * sampleRate
    return line.read(Math.max(2, smp))
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const out = outputs[0]
    if (!out || out.length === 0) return true
    const outL = out[0]
    const outR = out.length > 1 ? out[1] : out[0]
    const inL = input && input[0] ? input[0] : null
    const inR = input && input.length > 1 ? input[1] : inL
    const n = outL.length
    this.update()

    for (let i = 0; i < n; i++) {
      const xL = inL ? inL[i] : 0
      const xR = inR ? inR[i] : xL

      this.wowPhase += 0.42 / sampleRate
      if (this.wowPhase >= 1) this.wowPhase -= 1
      this.flutterPhase += 5.7 / sampleRate
      if (this.flutterPhase >= 1) this.flutterPhase -= 1
      const age = 0.55 + (1 - this.s.rate) * 0.45
      const modL = (Math.sin(this.wowPhase * TWO_PI) * 0.00075 + Math.sin(this.flutterPhase * TWO_PI) * 0.00014) * age
      const modR = (Math.sin(this.wowPhase * TWO_PI + 0.7) * 0.00085 + Math.sin(this.flutterPhase * TWO_PI + 1.3) * 0.00016) * age

      const h1L = this.readTape(this.tapeL, this.d1, modL)
      const h2L = this.readTape(this.tapeL, this.d2, modL)
      const h3L = this.readTape(this.tapeL, this.d3, modL)
      const h1R = this.readTape(this.tapeR, this.d1 * 1.004, modR)
      const h2R = this.readTape(this.tapeR, this.d2 * 1.004, modR)
      const h3R = this.readTape(this.tapeR, this.d3 * 1.004, modR)

      const headsL = (this.heads & 1 ? h1L : 0) + (this.heads & 2 ? h2L : 0) + (this.heads & 4 ? h3L : 0)
      const headsR = (this.heads & 1 ? h1R : 0) + (this.heads & 2 ? h2R : 0) + (this.heads & 4 ? h3R : 0)

      // Feedback network: bass/treble shelves, tape saturation and a gentle
      // low/high cut keep the repeats from turning into a scream.
      let fbL = this.fbLpL.lp(headsL, this.fbLpCoef)
      let fbR = this.fbLpR.lp(headsR, this.fbLpCoef)
      const lowL = this.bassLpL.lp(fbL, this.bassCoef)
      const lowR = this.bassLpR.lp(fbR, this.bassCoef)
      const highL = fbL - this.trebleLpL.lp(fbL, this.trebleCoef)
      const highR = fbR - this.trebleLpR.lp(fbR, this.trebleCoef)
      fbL = fbL + this.bass * 0.75 * lowL + this.treble * 0.85 * highL
      fbR = fbR + this.bass * 0.75 * lowR + this.treble * 0.85 * highR
      fbL = tanhNorm(fbL * 1.4, 1.5) * 0.92
      fbR = tanhNorm(fbR * 1.4, 1.5) * 0.92

      const recL = tanhNorm(xL + fbL * this.intensity, 1.25)
      const recR = tanhNorm(xR + fbR * this.intensity, 1.25)
      this.tapeL.write(recL)
      this.tapeR.write(recR)

      const dry = 0.78
      const spread = 0.15 + this.stereo * 0.5
      let echoL = h1L * (1 - spread * 0.5) + h2L * 0.62 + h3L * (0.45 + spread * 0.3)
      let echoR = h1R * (0.45 + spread * 0.3) + h2R * 0.62 + h3R * (1 - spread * 0.5)
      echoL *= this.echoVol * 0.7
      echoR *= this.echoVol * 0.7

      let revL = 0
      let revR = 0
      if (this.useSpring) {
        const sendL = xL * 0.55 + headsL * 0.2
        const sendR = xR * 0.55 + headsR * 0.2
        revL = this.springL.process(sendL) * this.revVol
        revR = this.springR.process(sendR) * this.revVol
      }

      outL[i] = Math.max(-1, Math.min(1, dry * xL + echoL + revL * 0.75))
      if (outR !== outL) outR[i] = Math.max(-1, Math.min(1, dry * xR + echoR + revR * 0.75))
    }
    return true
  }
}

/* ────────────────────────────────────────────────────────────────────────────
   Biscuit
   ──────────────────────────────────────────────────────────────────────────── */

const BISCUIT_STEP = [0.12, 0.62, 0.28, 0.9, 0.45, 0.16, 0.72, 0.38]

class PitchShifter {
  constructor(sr) {
    this.sr = sr
    this.buf = new DelayLine(0.2, sr)
    this.grain = Math.floor(sr * 0.05)
    this.pos = 0
  }
  process(x, ratio) {
    this.buf.write(x)
    this.pos += ratio
    if (this.pos >= this.grain) this.pos -= this.grain
    const p2 = (this.pos + this.grain * 0.5) % this.grain
    const d1 = this.grain - this.pos
    const d2 = this.grain - p2
    const w1 = 0.5 - 0.5 * Math.cos((TWO_PI * this.pos) / this.grain)
    const w2 = 1 - w1
    return this.buf.read(Math.max(2, d1)) * w1 + this.buf.read(Math.max(2, d2)) * w2
  }
}

class BiscuitProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.target = {
      enabled: false,
      drive: 0.35,
      clock: 0.62,
      naked: 0.4,
      dressed: 0.85,
      freq: 0.6,
      q: 0.32,
      filter: 'lp',
      bits: 255,
      invert: 0,
      brain: 'wave',
      brainOn: false,
      brainAmount: 0.5,
      brainRate: 0.4,
    }
    this.s = {
      drive: 0.35,
      clock: 0.62,
      naked: 0.4,
      dressed: 0.85,
      freq: 0.6,
      q: 0.32,
      brainAmount: 0.5,
      brainRate: 0.4,
    }
    this.holdPhase = 0
    this.heldL = 0
    this.heldR = 0
    this.svfL = { ic1: 0, ic2: 0 }
    this.svfR = { ic1: 0, ic2: 0 }
    this.stepPhase = 0
    this.stepIndex = 0
    this.delayL = new DelayLine(0.6, sampleRate)
    this.delayR = new DelayLine(0.6, sampleRate)
    this.delayLpL = new OnePole()
    this.delayLpR = new OnePole()
    this.pitchL = new PitchShifter(sampleRate)
    this.pitchR = new PitchShifter(sampleRate)
    this.port.onmessage = (e) => Object.assign(this.target, e.data || {})
  }

  update() {
    const t = this.target
    for (const k of Object.keys(this.s)) this.s[k] += (t[k] - this.s[k]) * 0.12
    this.clockHz = 250 * Math.pow(120, this.s.clock)
    this.cutoff = 20 * Math.pow(750, this.s.freq)
    this.q = 0.5 + this.s.q * 11
    this.filterMode = t.filter
    this.bits = t.bits & 255
    this.invert = t.invert & 255
    this.brainOn = !!t.brainOn
    this.brain = t.brain
    this.brainAmount = this.s.brainAmount
    this.brainRate = this.s.brainRate
    this.drive = 1 + this.s.drive * 7
    this.naked = this.s.naked
    this.dressed = this.s.dressed
    this.updateFilterCoefs(this.cutoff)
  }

  updateFilterCoefs(cutoff) {
    this.g = Math.tan((Math.PI * Math.min(cutoff, sampleRate * 0.45)) / sampleRate)
    this.k = 1 / this.q
    this.a1 = 1 / (1 + this.g * (this.g + this.k))
    this.a2 = this.g * this.a1
    this.a3 = this.g * this.a2
  }

  quantize8(x) {
    const u = Math.round((clamp(x, -1, 1) * 0.5 + 0.5) * 255)
    const v = (u ^ this.invert) & this.bits
    if (this.bits === 0) return 0
    return (v / 255) * 2 - 1
  }

  svf(x, st) {
    const g = this.g
    const k = this.k
    const a1 = this.a1
    const a2 = this.a2
    const a3 = this.a3
    const v3 = x - st.ic2
    const v1 = a1 * st.ic1 + a2 * v3
    const v2 = st.ic2 + a2 * st.ic1 + a3 * v3
    st.ic1 = 2 * v1 - st.ic1
    st.ic2 = 2 * v2 - st.ic2
    const high = x - k * v1 - v2
    return this.filterMode === 'bp' ? v1 : this.filterMode === 'hp' ? high : v2
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const out = outputs[0]
    if (!out || out.length === 0) return true
    const outL = out[0]
    const outR = out.length > 1 ? out[1] : out[0]
    const inL = input && input[0] ? input[0] : null
    const inR = input && input.length > 1 ? input[1] : inL
    const n = outL.length
    this.update()

    for (let i = 0; i < n; i++) {
      let dryL = inL ? inL[i] : 0
      let dryR = inR ? inR[i] : dryL
      dryL = Math.max(-1.5, Math.min(1.5, dryL))
      dryR = Math.max(-1.5, Math.min(1.5, dryR))

      // Diode clipper in front of the converters.
      const dL = dryL + 0.22 * Math.tanh(dryL * 1.8)
      const dR = dryR + 0.22 * Math.tanh(dryR * 1.8)
      let inL2 = Math.tanh(dL * this.drive) / Math.tanh(this.drive)
      let inR2 = Math.tanh(dR * this.drive) / Math.tanh(this.drive)

      // Sample clock: 250 Hz to 30 kHz, sample-and-hold + 8-bit word.
      this.holdPhase += this.clockHz / sampleRate
      if (this.holdPhase >= 1) {
        this.holdPhase -= 1
        this.heldL = this.quantize8(inL2)
        this.heldR = this.quantize8(inR2)
      }
      let wetL = this.heldL
      let wetR = this.heldR

      if (this.brainOn) {
        if (this.brain === 'wave') {
          const k = 1 + this.brainAmount * 7
          wetL = Math.sin(wetL * k * Math.PI * 0.5) * (0.6 + this.brainAmount * 0.4) + wetL * (1 - this.brainAmount)
          wetR = Math.sin(wetR * k * Math.PI * 0.5) * (0.6 + this.brainAmount * 0.4) + wetR * (1 - this.brainAmount)
        } else if (this.brain === 'delay') {
          const time = 0.018 + this.brainRate * 0.32
          const smp = Math.max(2, time * sampleRate)
          this.delayL.write(wetL)
          this.delayR.write(wetR)
          const dl = this.delayL.read(smp)
          const dr = this.delayR.read(Math.max(2, smp * 1.13))
          const fb = 0.15 + this.brainAmount * 0.68
          this.delayL.write(wetL + dl * fb)
          this.delayR.write(wetR + dr * fb)
          const cL = this.delayLpL.lp(dl, 0.25)
          const cR = this.delayLpR.lp(dr, 0.25)
          wetL = wetL * (1 - this.brainAmount) + cL * this.brainAmount
          wetR = wetR * (1 - this.brainAmount) + cR * this.brainAmount
        } else if (this.brain === 'pitch') {
          const ratio = 0.5 + this.brainRate * 1.5
          const pL = this.pitchL.process(wetL, ratio)
          const pR = this.pitchR.process(wetR, ratio * 1.01)
          wetL = wetL * (1 - this.brainAmount) + pL * this.brainAmount
          wetR = wetR * (1 - this.brainAmount) + pR * this.brainAmount
        } else if (this.brain === 'step') {
          this.stepPhase += (0.4 + this.brainRate * 7) / sampleRate
          if (this.stepPhase >= 1) {
            this.stepPhase -= 1
            this.stepIndex = (this.stepIndex + 1) % 8
          }
          const target = BISCUIT_STEP[this.stepIndex]
          this.cutoff *= 0.5 + target * (1 + this.brainAmount * 2)
          this.updateFilterCoefs(this.cutoff)
        }
      }

      // Naked / Dressed mix, then the 12 dB multimode analogue filter.
      const mixL = dryL * this.naked + wetL * this.dressed
      const mixR = dryR * this.naked + wetR * this.dressed
      let yL = this.svf(mixL * 0.72, this.svfL)
      let yR = this.svf(mixR * 0.72, this.svfR)
      if (this.brainOn && this.brain === 'step') {
        // Cutoff was temporarily stepped; restore for the next sample.
        this.cutoff = 20 * Math.pow(750, this.s.freq)
        this.updateFilterCoefs(this.cutoff)
      }
      outL[i] = Math.max(-1, Math.min(1, Math.tanh(yL * 1.1)))
      if (outR !== outL) outR[i] = Math.max(-1, Math.min(1, Math.tanh(yR * 1.1)))
    }
    return true
  }
}

registerProcessor('dimension-c-processor', DimensionCProcessor)
registerProcessor('space-echo-processor', SpaceEchoProcessor)
registerProcessor('biscuit-processor', BiscuitProcessor)
