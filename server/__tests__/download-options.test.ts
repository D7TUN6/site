import { describe, it, expect } from 'vitest'

type DownloadOptions = {
  format: string
  sampleRate: number
  bitDepth: number
  channels: number
  resampler: string
  resamplePrecision: number
  intermediateRate: number
  limiterPeak: number
  dither: string
  flacCompression: number
  normalize: string
  preserveMetadata: boolean
  bitrateMode: string
  bitrate: number
}

function parseOptions(body: Record<string, unknown>): DownloadOptions {
  const format = typeof body.format === 'string' ? body.format : 'flac'
  return {
    format,
    sampleRate: typeof body.sampleRate === 'number' ? body.sampleRate : 44100,
    bitDepth: (typeof body.bitDepth === 'number' ? body.bitDepth : 16) as number,
    channels: (typeof body.channels === 'number' ? body.channels : 2) as number,
    resampler: (typeof body.resampler === 'string' ? body.resampler : 'sox') as string,
    resamplePrecision: typeof body.resamplePrecision === 'number' ? body.resamplePrecision : 33,
    intermediateRate: typeof body.intermediateRate === 'number' ? body.intermediateRate : 768000,
    limiterPeak: typeof body.limiterPeak === 'number' ? body.limiterPeak : -1,
    dither: typeof body.dither === 'string' ? body.dither : 'shibata',
    flacCompression: typeof body.flacCompression === 'number' ? body.flacCompression : 8,
    normalize: typeof body.normalize === 'string' ? body.normalize : 'off',
    preserveMetadata: typeof body.preserveMetadata === 'boolean' ? body.preserveMetadata : true,
    bitrateMode: (typeof body.bitrateMode === 'string' ? body.bitrateMode : 'vbr') as string,
    bitrate: typeof body.bitrate === 'number' ? body.bitrate : 192,
  }
}

describe('parseOptions', () => {
  it('uses defaults when body is empty', () => {
    const opts = parseOptions({})
    expect(opts.format).toBe('flac')
    expect(opts.sampleRate).toBe(44100)
    expect(opts.bitDepth).toBe(16)
    expect(opts.channels).toBe(2)
    expect(opts.resampler).toBe('sox')
    expect(opts.resamplePrecision).toBe(33)
    expect(opts.intermediateRate).toBe(768000)
    expect(opts.limiterPeak).toBe(-1)
    expect(opts.dither).toBe('shibata')
    expect(opts.flacCompression).toBe(8)
    expect(opts.normalize).toBe('off')
    expect(opts.preserveMetadata).toBe(true)
    expect(opts.bitrateMode).toBe('vbr')
    expect(opts.bitrate).toBe(192)
  })

  it('parses all fields from body', () => {
    const opts = parseOptions({
      format: 'ogg-opus',
      sampleRate: 48000,
      bitDepth: 24,
      channels: 1,
      resampler: 'soxr',
      resamplePrecision: 28,
      intermediateRate: 384000,
      limiterPeak: -3,
      dither: 'tpdf',
      flacCompression: 5,
      normalize: 'standard',
      preserveMetadata: false,
      bitrateMode: 'cbr',
      bitrate: 128,
    })
    expect(opts.format).toBe('ogg-opus')
    expect(opts.sampleRate).toBe(48000)
    expect(opts.bitDepth).toBe(24)
    expect(opts.channels).toBe(1)
    expect(opts.resampler).toBe('soxr')
    expect(opts.resamplePrecision).toBe(28)
    expect(opts.intermediateRate).toBe(384000)
    expect(opts.limiterPeak).toBe(-3)
    expect(opts.dither).toBe('tpdf')
    expect(opts.flacCompression).toBe(5)
    expect(opts.normalize).toBe('standard')
    expect(opts.preserveMetadata).toBe(false)
    expect(opts.bitrateMode).toBe('cbr')
    expect(opts.bitrate).toBe(128)
  })

  it('handles partial body gracefully', () => {
    const opts = parseOptions({ format: 'wav', sampleRate: 96000 })
    expect(opts.format).toBe('wav')
    expect(opts.sampleRate).toBe(96000)
    expect(opts.bitDepth).toBe(16)
    expect(opts.bitrate).toBe(192)
  })
})
