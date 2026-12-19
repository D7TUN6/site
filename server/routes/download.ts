import { createReadStream } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { stat } from 'node:fs/promises'
import type { ReleaseDownloadService, DownloadOptions, JobEvent } from '../lib/release-download-service.js'

const RESAMPLERS = new Set(['sox', 'soxr', 'swr'])
const DITHERS = new Set([
  'none', 'tpdf', 'sloped-tpdf', 'shibata', 'lipshitz', 'f-weighted',
  'modified-e-weighted', 'improved-e-weighted', 'gesemann', 'low-shibata', 'high-shibata',
])
const LIMITER_PEAKS = new Set([0, -1, -2, -3])
const BIT_DEPTHS = new Set([8, 16, 24, 32, 64])
const CHANNEL_COUNTS = new Set([1, 2, 4, 8])

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function createDownloadRouter(service: ReleaseDownloadService) {
  const router = express.Router()

  router.post('/prepare', async (req, res) => {
    try {
      const body = req.body || {}
      const {
        slug, track, format, sampleRate, bitDepth, channels, resampler, bitrateMode, bitrate,
        resamplePrecision, intermediateRate, limiterPeak, dither, flacCompression, normalize, preserveMetadata,
      } = body

      if (!slug || typeof slug !== 'string') return res.status(400).json({ error: 'Invalid slug' })
      if (!service.isValidFormat(format)) return res.status(400).json({ error: 'Unsupported format' })

      const limiterNum = Number(limiterPeak)
      const parsedLimiter = LIMITER_PEAKS.has(limiterNum) ? limiterNum as DownloadOptions['limiterPeak'] : -1
      const parsedDepth = Number(bitDepth)
      const parsedChannels = Number(channels)
      const opts: DownloadOptions = {
        format,
        sampleRate: clampInt(sampleRate, 48000, 8000, 768000),
        bitDepth: (BIT_DEPTHS.has(parsedDepth) ? parsedDepth : 24) as DownloadOptions['bitDepth'],
        channels: (CHANNEL_COUNTS.has(parsedChannels) ? parsedChannels : 2) as DownloadOptions['channels'],
        resampler: (typeof resampler === 'string' && RESAMPLERS.has(resampler) ? resampler : 'sox') as DownloadOptions['resampler'],
        resamplePrecision: clampInt(resamplePrecision, 33, 15, 33),
        intermediateRate: clampInt(intermediateRate, 768000, 8000, 1536000),
        limiterPeak: parsedLimiter,
        dither: (typeof dither === 'string' && DITHERS.has(dither) ? dither : 'shibata') as DownloadOptions['dither'],
        flacCompression: clampInt(flacCompression, 8, 0, 8),
        normalize: normalize === 'standard' ? 'standard' : 'off',
        preserveMetadata: preserveMetadata !== false && preserveMetadata !== 'false' && preserveMetadata !== 0 && preserveMetadata !== '0',
        bitrateMode: (bitrateMode === 'cbr' ? 'cbr' : 'vbr') as DownloadOptions['bitrateMode'],
        bitrate: clampInt(bitrate, 320, 32, 1024),
      }

      let jobId: string
      if (track != null) {
        service.validateTrackRequest(slug, String(track))
        jobId = await service.startTrackJob(slug, Number(track), opts)
      } else {
        service.validateReleaseRequest(slug)
        jobId = await service.startReleaseJob(slug, opts)
      }

      res.json({ jobId })
    } catch (err: unknown) {
      const status = typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number' ? err.status : 500
      res.status(status).json({ error: err instanceof Error && err.message ? err.message : 'Internal error' })
    }
  })

  router.get('/job/:jobId', async (req, res) => {
    const jobId = req.params.jobId
    const job = service.getJob(jobId)

    if (!job) return res.status(404).json({ error: 'Job not found' })

    if (job.done && job.filePath) {
      const stats = await stat(job.filePath).catch(() => null)
      if (!stats) return res.status(404).json({ error: 'File not found' })

      const filename = encodeURIComponent(job.filename || 'download')
      const ext = path.extname(job.filename || '').toLowerCase()
      const isZip = ext === '.zip'
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${filename}; filename="${job.filename || 'download'}"`)
      res.setHeader('Content-Type', isZip ? 'application/zip' : 'application/octet-stream')
      res.setHeader('Content-Length', String(stats.size))

      const stream = createReadStream(job.filePath, { highWaterMark: 1024 * 1024 })
      stream.pipe(res)

      req.on('close', () => { stream.destroy() })
      req.on('error', () => { stream.destroy() })
      stream.on('error', () => { res.end() })
      return
    }

    if (job.done && job.error) {
      return res.status(500).json({ error: job.error })
    }

    res.status(202).json({ jobId, done: job.done })
  })

  router.get('/job/:jobId/events', (req, res) => {
    const jobId = req.params.jobId
    const job = service.getJob(jobId)

    if (!job) {
      res.status(404).json({ error: 'Job not found' })
      return
    }

    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    res.flushHeaders()

    const onEvent = (event: JobEvent) => {
      try { res.write(`data: ${JSON.stringify(event)}\n\n`) } catch { /* ignore if closed */ }
    }

    // Replay all buffered events for late connections
    for (const ev of job.events) {
      onEvent(ev)
    }

    // If already done, close after replaying
    if (job.done) {
      res.end()
      return
    }

    job.emitter.on('event', onEvent)

    // Keep SSE alive during long conversions (e.g. 192kHz/32-bit multi-hour files)
    const heartbeat = setInterval(() => {
      try { res.write(':heartbeat\n\n') } catch { /* ignore if closed */ }
    }, 30_000)

    const cleanup = () => {
      job.emitter.off('event', onEvent)
      clearInterval(heartbeat)
      try { res.end() } catch { /* ignore if already closed */ }
    }

    req.on('close', cleanup)
    req.on('error', cleanup)
  })

  return router
}
