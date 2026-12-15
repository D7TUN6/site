import { createReadStream } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { stat } from 'node:fs/promises'
import type { ReleaseDownloadService, DownloadOptions } from '../lib/release-download-service.js'

export function createDownloadRouter(service: ReleaseDownloadService) {
  const router = express.Router()

  router.post('/prepare', async (req, res) => {
    try {
      const { slug, track, format, sampleRate, bitDepth, channels, resampler, bitrateMode, bitrate } = req.body || {}

      if (!slug || typeof slug !== 'string') return res.status(400).json({ error: 'Invalid slug' })
      if (!service.isValidFormat(format)) return res.status(400).json({ error: 'Unsupported format' })

      const opts: DownloadOptions = {
        format,
        sampleRate: Number(sampleRate) || 44100,
        bitDepth: (Number(bitDepth) || 16) as DownloadOptions['bitDepth'],
        channels: (Number(channels) || 2) as DownloadOptions['channels'],
        resampler: (resampler || 'none') as DownloadOptions['resampler'],
        bitrateMode: (bitrateMode || 'vbr') as DownloadOptions['bitrateMode'],
        bitrate: Number(bitrate) || 320,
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
    } catch (err: any) {
      const status = err.status || 500
      res.status(status).json({ error: err.message || 'Internal error' })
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

    const onEvent = (event: any) => {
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
