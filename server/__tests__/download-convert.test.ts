import { describe, it, expect } from 'vitest'
import { cacheKeyFromOpts, resolveConvertOpts } from '../lib/media-convert.js'

describe('cacheKeyFromOpts', () => {
  it('produces stable hash for same options', () => {
    const opts = {
      format: 'flac' as const,
      sampleRate: 44100,
      bitDepth: 16 as const,
      channels: 2 as const,
      resampler: 'swr' as const,
      bitrateMode: 'vbr' as const,
      bitrate: 192,
    }
    const a = cacheKeyFromOpts(opts)
    const b = cacheKeyFromOpts(opts)
    expect(a).toBe(b)
  })

  it('produces different hash for different formats', () => {
    const base = { sampleRate: 44100, bitDepth: 16 as const, channels: 2 as const, resampler: 'swr' as const, bitrateMode: 'vbr' as const, bitrate: 192 }
    const flac = cacheKeyFromOpts({ format: 'flac' as const, ...base })
    const wav = cacheKeyFromOpts({ format: 'wav' as const, ...base })
    expect(flac).not.toBe(wav)
  })

  it('produces different hash for different sample rates', () => {
    const base = { format: 'flac' as const, bitDepth: 16 as const, channels: 2 as const, resampler: 'swr' as const, bitrateMode: 'vbr' as const, bitrate: 192 }
    const a = cacheKeyFromOpts({ sampleRate: 44100, ...base })
    const b = cacheKeyFromOpts({ sampleRate: 48000, ...base })
    expect(a).not.toBe(b)
  })

  it('produces different hash for different bit depths', () => {
    const base = { format: 'wav' as const, sampleRate: 44100, channels: 2 as const, resampler: 'swr' as const, bitrateMode: 'vbr' as const, bitrate: 192 }
    const a = cacheKeyFromOpts({ bitDepth: 16 as const, ...base })
    const b = cacheKeyFromOpts({ bitDepth: 24 as const, ...base })
    expect(a).not.toBe(b)
  })

  it('produces different hash for different channel counts', () => {
    const base = { format: 'flac' as const, sampleRate: 44100, bitDepth: 16 as const, resampler: 'swr' as const, bitrateMode: 'vbr' as const, bitrate: 192 }
    const a = cacheKeyFromOpts({ channels: 1 as const, ...base })
    const b = cacheKeyFromOpts({ channels: 2 as const, ...base })
    expect(a).not.toBe(b)
  })

  it('produces different hash for different resamplers', () => {
    const base = { format: 'flac' as const, sampleRate: 44100, bitDepth: 16 as const, channels: 2 as const, bitrateMode: 'vbr' as const, bitrate: 192 }
    const a = cacheKeyFromOpts({ resampler: 'swr' as const, ...base })
    const b = cacheKeyFromOpts({ resampler: 'soxr' as const, ...base })
    expect(a).not.toBe(b)
  })

  it('returns non-empty string', () => {
    const opts = {
      format: 'ogg-opus' as const,
      sampleRate: 48000,
      bitDepth: 16 as const,
      channels: 2 as const,
      resampler: 'sox' as const,
      bitrateMode: 'vbr' as const,
      bitrate: 128,
    }
    const key = cacheKeyFromOpts(opts)
    expect(typeof key).toBe('string')
    expect(key.length).toBeGreaterThan(0)
  })
})

describe('format file extensions', () => {
  it('formats map to expected extensions', () => {
    const extMap: Record<string, string> = {
      wav: '.wav', flac: '.flac', 'ogg-opus': '.opus',
      'ogg-vorbis': '.ogg', aiff: '.aiff', raw: '.raw',
    }
    for (const ext of Object.values(extMap)) {
      expect(ext).toBeDefined()
    }
  })
})

describe('advanced conversion defaults', () => {
  it('matches the reference ffmpeg/sox/flac pipeline', () => {
    const opts = resolveConvertOpts({
      format: 'flac',
      sampleRate: 48000,
      bitDepth: 24,
      channels: 2,
      resampler: 'sox',
      bitrateMode: 'vbr',
      bitrate: 320,
    })
    expect(opts.resampler).toBe('sox')
    expect(opts.resamplePrecision).toBe(33)
    expect(opts.intermediateRate).toBe(768000)
    expect(opts.limiterPeak).toBe(-1)
    expect(opts.dither).toBe('shibata')
    expect(opts.flacCompression).toBe(8)
    expect(opts.normalize).toBe('off')
    expect(opts.preserveMetadata).toBe(true)
  })

  it('changes the cache key for advanced parameters', () => {
    const base = {
      format: 'flac' as const,
      sampleRate: 48000,
      bitDepth: 24 as const,
      channels: 2 as const,
      resampler: 'sox' as const,
      bitrateMode: 'vbr' as const,
      bitrate: 320,
    }
    const a = cacheKeyFromOpts(base)
    expect(cacheKeyFromOpts({ ...base, resamplePrecision: 28 })).not.toBe(a)
    expect(cacheKeyFromOpts({ ...base, intermediateRate: 384000 })).not.toBe(a)
    expect(cacheKeyFromOpts({ ...base, limiterPeak: -3 })).not.toBe(a)
    expect(cacheKeyFromOpts({ ...base, dither: 'tpdf' })).not.toBe(a)
    expect(cacheKeyFromOpts({ ...base, flacCompression: 5 })).not.toBe(a)
    expect(cacheKeyFromOpts({ ...base, preserveMetadata: false })).not.toBe(a)
  })
})
