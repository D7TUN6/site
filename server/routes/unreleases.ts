import { Router } from 'express'
import busboy from 'busboy'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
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
    // Stream a store-method ZIP instead of loading the whole (multi-GB)
    // unreleases collection into JSZip memory. Data descriptors let each
    // track's CRC/size be filled in after its bytes are streamed.
    const entries = release.tracks.map((track) => ({
      file: track.file,
      name: Buffer.from(track.file, 'utf8'),
      size: track.size,
      abs: path.join(releasesRoot, release.slug, track.file),
    }))
    const now = new Date()
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() / 2) & 0x1f)
    const dosDate = (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f)
    const totalLength =
      entries.reduce((sum, e) => sum + 30 + e.name.length + e.size + 16, 0) +
      entries.reduce((sum, e) => sum + 46 + e.name.length, 0) +
      22

    res.status(200)
    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', `attachment; filename="${release.slug}.zip"`)
    res.setHeader('Content-Length', String(totalLength))
    res.setHeader('Cache-Control', 'no-store')

    const write = (buf: Buffer): Promise<void> => {
      if (res.destroyed) return Promise.resolve()
      return new Promise((resolve, reject) => {
        const onDrain = () => {
          res.off('error', onError)
          res.off('close', onClose)
          resolve()
        }
        const onError = (err: Error) => {
          res.off('drain', onDrain)
          res.off('close', onClose)
          reject(err)
        }
        const onClose = () => {
          res.off('drain', onDrain)
          res.off('error', onError)
          resolve()
        }
        res.once('drain', onDrain)
        res.once('error', onError)
        res.once('close', onClose)
        res.write(buf)
      })
    }

    const crcTable = (() => {
      const table = new Uint32Array(256)
      for (let i = 0; i < 256; i++) {
        let c = i
        for (let k = 0; k < 8; k++) c = c & 1 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1
        table[i] = c >>> 0
      }
      return table
    })()
    const crcUpdate = (crc: number, chunk: Buffer): number => {
      let c = (crc ^ 0xffffffff) >>> 0
      for (let i = 0; i < chunk.length; i++) c = (crcTable[(c ^ chunk[i]) & 0xff] ^ (c >>> 8)) >>> 0
      return (c ^ 0xffffffff) >>> 0
    }

    try {
      let offset = 0
      const central: Buffer[] = []
      for (const entry of entries) {
        if (res.destroyed) return
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0)
        local.writeUInt16LE(20, 4)
        local.writeUInt16LE(0x0808, 6)
        local.writeUInt16LE(0, 8)
        local.writeUInt16LE(dosTime, 10)
        local.writeUInt16LE(dosDate, 12)
        local.writeUInt32LE(0, 14)
        local.writeUInt32LE(0, 18)
        local.writeUInt32LE(0, 22)
        local.writeUInt16LE(entry.name.length, 26)
        local.writeUInt16LE(0, 28)
        await write(local)
        await write(entry.name)
        const headerOffset = offset
        offset += 30 + entry.name.length
        let crc = 0
        let written = 0
        for await (const chunk of createReadStream(entry.abs, { highWaterMark: 1024 * 1024 })) {
          if (res.destroyed) return
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          crc = crcUpdate(crc, buf)
          written += buf.length
          await write(buf)
          offset += buf.length
        }
        const descriptor = Buffer.alloc(16)
        descriptor.writeUInt32LE(0x08074b50, 0)
        descriptor.writeUInt32LE(crc, 4)
        descriptor.writeUInt32LE(written, 8)
        descriptor.writeUInt32LE(written, 12)
        await write(descriptor)
        offset += 16

        const cd = Buffer.alloc(46)
        cd.writeUInt32LE(0x02014b50, 0)
        cd.writeUInt16LE(20, 4)
        cd.writeUInt16LE(20, 6)
        cd.writeUInt16LE(0x0808, 8)
        cd.writeUInt16LE(0, 10)
        cd.writeUInt16LE(dosTime, 12)
        cd.writeUInt16LE(dosDate, 14)
        cd.writeUInt32LE(crc, 16)
        cd.writeUInt32LE(written, 20)
        cd.writeUInt32LE(written, 24)
        cd.writeUInt16LE(entry.name.length, 28)
        cd.writeUInt16LE(0, 30)
        cd.writeUInt16LE(0, 32)
        cd.writeUInt16LE(0, 34)
        cd.writeUInt16LE(0, 36)
        cd.writeUInt32LE(0, 38)
        cd.writeUInt32LE(headerOffset, 42)
        central.push(cd, entry.name)
      }
      const cdStart = offset
      for (const part of central) {
        await write(part)
        offset += part.length
      }
      const end = Buffer.alloc(22)
      end.writeUInt32LE(0x06054b50, 0)
      end.writeUInt16LE(0, 4)
      end.writeUInt16LE(0, 6)
      end.writeUInt16LE(entries.length, 8)
      end.writeUInt16LE(entries.length, 10)
      end.writeUInt32LE(offset - cdStart, 12)
      end.writeUInt32LE(cdStart, 16)
      end.writeUInt16LE(0, 20)
      await write(end)
      res.end()
    } catch {
      res.destroy()
    }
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
