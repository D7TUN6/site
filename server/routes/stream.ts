import { Router } from 'express'
import { createReadStream, existsSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import path from 'node:path'

type Quality = 'extreme_lobit' | 'low' | 'medium' | 'high' | 'superb'

const QUALITIES: Record<Quality, { codec: string; bitrate: string | null; channels: number; sampleRate: number | null; format: string; mime: string; ext: string }> = {
  extreme_lobit: { codec: 'libmp3lame', bitrate: '32k', channels: 1, sampleRate: 22050, format: 'mp3', mime: 'audio/mpeg', ext: 'mp3' },
  low:           { codec: 'libmp3lame', bitrate: '64k', channels: 2, sampleRate: 44100, format: 'mp3', mime: 'audio/mpeg', ext: 'mp3' },
  medium:        { codec: 'libmp3lame', bitrate: '128k', channels: 2, sampleRate: 44100, format: 'mp3', mime: 'audio/mpeg', ext: 'mp3' },
  high:          { codec: 'libmp3lame', bitrate: '192k', channels: 2, sampleRate: 44100, format: 'mp3', mime: 'audio/mpeg', ext: 'mp3' },
  superb:        { codec: 'flac', bitrate: null, channels: 2, sampleRate: null, format: 'flac', mime: 'audio/flac', ext: 'flac' },
}

type StreamCollection = 'music' | 'analogue' | 'exethyl' | 'unreleases'

function parseStreamTrackId(
  trackId: string,
): { collection: StreamCollection; slug: string; index: number } | null {
  let collection: StreamCollection = 'music'
  let rest = trackId
  for (const candidate of ['analogue', 'exethyl', 'unreleases'] as const) {
    if (trackId.startsWith(`${candidate}:`)) {
      collection = candidate
      rest = trackId.slice(candidate.length + 1)
      break
    }
  }
  const parts = rest.split('::')
  if (parts.length !== 2) return null
  const index = Number(parts[1])
  if (!Number.isInteger(index) || index < 1) return null
  return { collection, slug: parts[0], index }
}

type StreamManifest = {
  releases: Array<{ slug: string; sourceDirName: string; tracks: Array<{ index: number; title: string; sourceUrl: string | null }> }>
}

export function createStreamRouter(manifests: Record<StreamCollection, string>, publicDir: string) {
  const router = Router()
  const cache = new Map<string, { manifest: StreamManifest | null; mtimeMs: number }>()

  // Rebuilds rewrite the manifest in place. Cache per collection, but re-read
  // whenever the file changes so a newly created/edited release is
  // streamable without a process restart.
  async function loadManifest(collection: StreamCollection): Promise<StreamManifest | null> {
    const manifestPath = manifests[collection]
    try {
      const info = await stat(manifestPath)
      const hit = cache.get(manifestPath)
      if (!hit || info.mtimeMs !== hit.mtimeMs) {
        const raw = await readFile(manifestPath, 'utf-8')
        cache.set(manifestPath, { manifest: JSON.parse(raw) as StreamManifest, mtimeMs: info.mtimeMs })
      }
    } catch (err) {
      console.error('Failed to load release manifest for streaming:', err)
    }
    return cache.get(manifestPath)?.manifest ?? null
  }

  router.get('/stream/:trackId', async (req, res) => {
    try {
      const { trackId } = req.params
      const qualityParam = (req.query.quality as string || 'medium') as Quality

      if (!QUALITIES[qualityParam]) {
        res.status(400).json({ error: `Invalid quality. Use: ${Object.keys(QUALITIES).join(', ')}` })
        return
      }

      const parsed = parseStreamTrackId(trackId)
      if (!parsed) {
        res.status(400).json({ error: 'Invalid trackId format. Use {slug}::{index}' })
        return
      }
      const { collection, slug, index } = parsed

      const m = await loadManifest(collection)
      if (!m) { res.status(500).json({ error: 'Failed to load manifest' }); return }
      const release = m.releases.find(r => r.slug === slug)
      if (!release) {
        res.status(404).json({ error: 'Release not found' })
        return
      }

      const track = release.tracks.find(t => t.index === index)
      if (!track || !track.sourceUrl) {
        res.status(404).json({ error: 'Track not found or no source file' })
        return
      }

      const sourcePath = path.join(publicDir, track.sourceUrl.replace(/^\//, ''))
      if (!existsSync(sourcePath)) {
        res.status(404).json({ error: 'Source file not found on disk' })
        return
      }

      const quality = QUALITIES[qualityParam]
      const requestedStart = Number(req.query.start)
      const start = Number.isFinite(requestedStart) && requestedStart > 0 ? requestedStart : 0

      if (qualityParam === 'superb') {
        const fileInfo = await stat(sourcePath)
        res.set('Content-Type', quality.mime)
        res.set('Content-Disposition', `inline; filename="${track.title}.${quality.ext}"`)
        res.set('Accept-Ranges', 'bytes')

        const rangeHeader = req.headers.range
        const rangeMatch = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null
        if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
          let start: number
          let end: number
          if (rangeMatch[1] === '') {
            start = Math.max(fileInfo.size - Number(rangeMatch[2]), 0)
            end = fileInfo.size - 1
          } else {
            start = Number(rangeMatch[1])
            end = rangeMatch[2] ? Number(rangeMatch[2]) : fileInfo.size - 1
          }
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileInfo.size) {
            res.status(416).set('Content-Range', `bytes */${fileInfo.size}`).end()
            return
          }
          end = Math.min(end, fileInfo.size - 1)
          res.status(206)
          res.set('Content-Range', `bytes ${start}-${end}/${fileInfo.size}`)
          res.set('Content-Length', String(end - start + 1))
          const stream = createReadStream(sourcePath, { start, end })
          stream.pipe(res)
          stream.on('error', () => { if (!res.headersSent) res.status(500).end() })
          return
        }

        res.set('Content-Length', String(fileInfo.size))
        const stream = createReadStream(sourcePath)
        stream.pipe(res)
        stream.on('error', () => { if (!res.headersSent) res.status(500).end() })
        return
      }

      res.set('Content-Type', quality.mime)
      res.set('Content-Disposition', `inline; filename="${track.title}.${quality.ext}"`)

      const ffArgs = [
        '-y',
        ...(start > 0 ? ['-ss', String(start)] : []),
        '-i', sourcePath,
        '-map', '0:a:0',
        '-c:a', quality.codec,
        ...(quality.bitrate ? ['-b:a', quality.bitrate] : []),
        ...(quality.sampleRate ? ['-ar', String(quality.sampleRate)] : []),
        '-ac', String(quality.channels),
        '-f', quality.format,
        'pipe:1',
      ]

      const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...ffArgs], { stdio: ['ignore', 'pipe', 'pipe'] })

      ff.stdout.pipe(res)

      let stderr = ''
      ff.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })

      ff.on('error', (err) => {
        if (!res.headersSent) res.status(500).json({ error: 'FFmpeg error', detail: err.message })
      })

      ff.on('close', (code) => {
        if (code !== 0 && !res.headersSent) {
          res.status(500).json({ error: 'FFmpeg failed', code, detail: stderr })
        }
      })

      req.on('close', () => {
        ff.kill('SIGTERM')
      })
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: err instanceof Error ? err.message : 'Internal error' })
    }
  })

  return router
}
