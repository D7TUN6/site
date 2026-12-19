import type { AudioEngineState } from './types.js'
import { EQ_BAND_COUNT } from './types.js'
import { createSafeParams } from './param-helpers.js'
import { registerPlugin } from './plugin-registry.js'
import type { AudioPlugin } from './plugin-registry.js'

export class EqProcessor {
  private ctx: AudioContext
  preAmp!: GainNode
  eqBands: BiquadFilterNode[] = []

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.createNodes()
  }

  private createNodes(): void {
    const ctx = this.ctx
    const safe = createSafeParams(ctx.sampleRate)

    this.preAmp = ctx.createGain()
    this.preAmp.gain.value = 1

    // Fixed 31-slot chain: bands beyond the active set stay transparent
    // (gain 0), so imported profiles of any size map slot-for-slot.
    const eqBands: BiquadFilterNode[] = []
    for (let i = 0; i < EQ_BAND_COUNT; i++) {
      const f = ctx.createBiquadFilter()
      f.type = i === 0 ? 'lowshelf' : i === EQ_BAND_COUNT - 1 ? 'highshelf' : 'peaking'
      f.frequency.value = safe.clampFreq(20 * Math.pow(1000, i / (EQ_BAND_COUNT - 1)))
      f.gain.value = 0
      f.Q.value = safe.clampQ(0.707)
      eqBands.push(f)
    }
    eqBands.forEach((band, i) => {
      if (i === 0) this.preAmp.connect(band)
      else eqBands[i - 1].connect(band)
    })
    this.eqBands = eqBands
  }

  get inputNode(): AudioNode {
    return this.preAmp
  }

  get outputNode(): AudioNode {
    return this.eqBands[EQ_BAND_COUNT - 1]
  }

  connect(prev: AudioNode): AudioNode {
    prev.connect(this.preAmp)
    return this.eqBands[EQ_BAND_COUNT - 1]
  }

  sync(state: AudioEngineState): void {
    const safe = createSafeParams(this.ctx.sampleRate)
    const preampDb = Math.max(-24, Math.min(24, state.eqPreampDb))
    this.preAmp.gain.value = Math.pow(10, preampDb / 20)
    for (let i = 0; i < this.eqBands.length; i++) {
      const node = this.eqBands[i]
      if (!node) continue
      const band = state.eqBands[i]
      if (band) {
        node.type = band.type
        node.frequency.value = safe.clampFreq(band.frequency)
        node.gain.value = safe.clampGain(band.gain)
        node.Q.value = safe.clampQ(band.q)
      } else {
        node.type = 'peaking'
        node.gain.value = 0
        node.Q.value = safe.clampQ(0.707)
      }
    }
  }

  resetRefs(): void {
    this.preAmp = null!
    this.eqBands = []
  }

  collectNodes(target: Set<object>): void {
    if (this.preAmp) target.add(this.preAmp)
    for (const b of this.eqBands) {
      if (b) target.add(b)
    }
  }
}

registerPlugin('eq', EqProcessor as unknown as new (ctx: AudioContext) => AudioPlugin)
