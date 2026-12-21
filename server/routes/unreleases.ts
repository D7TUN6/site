import { Router } from 'express'
import busboy from 'busboy'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'
import { enforceSameOrigin } from '../lib/request-origin.js'
import { requireAdmin } from '../middleware/require-auth.js'

const MEDIA_EXT = new Set([
  '.wav', '.flac', '.mp3', '.ogg', '.opus', '.m4a', '.aac', '.aiff', '.aif', '.wma', '.webm', '.mp4',
])
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/

type Track = { file: string; size: number }
type Unrelease = { slug: string; title: string; artist: string; date: string; tracks: Track[] }

const slugify = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)

const safeName = (value: string) =>
  path
    .basename(value)
    .replace(/[^A-Za-z0-9._ ()-]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160) || 'track'

export function createUnreleasesRouter(opts: { root: string }) {
  const releasesRoot = path.join(opts.root, 'public', 'media', 'unreleases')

  async function readRelease(slug: string): Promise<Unrelease | null> {
    if (!SLUG_RE.test(slug)) return null
    const dir = path.join(releasesRoot, slug)
    if (!existsSync(dir)) return null
    let meta: Record<string, unknown> = {}
    try {
      meta = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8'))
    } catch {
      /* optional */
    }
    const tracks: Track[] = []
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue
      if (!MEDIA_EXT.has(path.extname(entry.name).toLowerCase())) continue
      tracks.push({ file: entry.name, size: (await stat(path.join(dir, entry.name))).size })
    }
    tracks.sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }))
    return {
      slug,
      title: String(meta.title ?? slug),
      artist: String(meta.artist ?? 'd7tun6'),
      date: String(meta.date ?? ''),
      tracks,
    }
  }

  async function listReleases(): Promise<Unrelease[]> {
    if (!existsSync(releasesRoot)) return []
    const dirs = (await readdir(releasesRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && SLUG_RE.test(entry.name))
      .map((entry) => entry.name)
    const releases: Unrelease[] = []
    for (const slug of dirs) {
      const release = await readRelease(slug)
      if (release && release.tracks.length > 0) releases.push(release)
    }
    return releases.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.slug.localeCompare(b.slug)))
  }

  const router = Router()

  router.get('/', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json({ ok: true, releases: await listReleases() })
  })

  router.delete('/:slug', requireAdmin, enforceSameOrigin, async (req, res) => {
    const slug = String(req.params.slug)
    if (!SLUG_RE.test(slug)) return res.status(404).json({ error: 'not found' })
    const dir = path.join(releasesRoot, slug)
    if (!existsSync(dir)) return res.status(404).json({ error: 'not found' })
    await rm(dir, { recursive: true, force: true })
    res.json({ ok: true })
  })

  router.get('/:slug/zip', async (req, res) => {
    const release = await readRelease(String(req.params.slug))
    if (!release || release.tracks.length === 0) return res.status(404).json({ error: 'not found' })
    const zip = new JSZip()
    for (const track of release.tracks) {
      zip.file(track.file, await readFile(path.join(releasesRoot, release.slug, track.file)))
    }
    res.set('Content-Type', 'application/zip')
    res.set('Content-Disposition', `attachment; filename="${release.slug}.zip"`)
    const stream = zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true })
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  })

  router.get('/:slug/:file', async (req, res) => {
    const release = await readRelease(String(req.params.slug))
    const track = release?.tracks.find((entry) => entry.file === req.params.file)
    if (!release || !track) return res.status(404).json({ error: 'not found' })
    res.download(path.join(releasesRoot, release.slug, track.file), track.file)
  })

  router.post('/upload', requireAdmin, enforceSameOrigin, (req, res) => {
    const incoming = path.join(releasesRoot, '.incoming-' + Date.now().toString(36))
    const fields: Record<string, string> = {}
    const saved: string[] = []
    const writers: Array<Promise<void>> = []
    let failed: string | null = null

    const bb = busboy({ headers: req.headers, limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 200 } })
    bb.on('field', (name, value) => {
      fields[name] = value
    })
    bb.on('file', (_name, stream, info) => {
      const original = safeName(info.filename || 'track')
      let file = original
      for (let i = 2; saved.includes(file); i++) file = `${i}-${original}`
      saved.push(file)
      writers.push(
        new Promise<void>((resolve, reject) => {
          const out = createWriteStream(path.join(incoming, file))
          stream.on('limit', () => reject(new Error('file too large: ' + file)))
          stream.on('error', reject)
          out.on('error', reject)
          out.on('close', resolve)
          stream.pipe(out)
        }),
      )
    })
    bb.on('error', (error) => {
      failed = String(error)
    })
    bb.on('close', async () => {
      try {
        await Promise.all(writers)
        if (failed) throw new Error(failed)
        if (saved.length === 0) throw new Error('no files uploaded')
        const title = (fields.title || saved[0].replace(/\.[^.]+$/, '')).trim()
        const base = slugify(title) || 'unreleased'
        let slug = base
        for (let i = 2; existsSync(path.join(releasesRoot, slug)); i++) slug = `${base}-${i}`
        const final = path.join(releasesRoot, slug)
        await mkdir(final, { recursive: true })
        for (const file of saved) await rename(path.join(incoming, file), path.join(final, file))
        await writeFile(
          path.join(final, 'meta.json'),
          JSON.stringify(
            {
              title,
              artist: (fields.artist || 'd7tun6').trim(),
              date: (fields.date || new Date().toISOString().slice(0, 10)).trim(),
            },
            null,
            2,
          ),
        )
        await rm(incoming, { recursive: true, force: true })
        res.json({ ok: true, slug })
      } catch (error) {
        await rm(incoming, { recursive: true, force: true }).catch(() => {})
        res.status(400).json({ ok: false, error: error instanceof Error ? error.message : String(error) })
      }
    })

    void mkdir(incoming, { recursive: true })
      .then(() => req.pipe(bb))
      .catch((error) => {
        res.status(500).json({ ok: false, error: String(error) })
      })
  })

  return router
}
