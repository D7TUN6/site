import { createWriteStream } from 'node:fs'
import { access, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import busboy from 'busboy'
import express from 'express'
import sharp from 'sharp'
import type { RequestHandler } from 'express'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { requireAdmin } from '../../middleware/require-auth.js'
import { spawnRebuild } from '../../lib/media-convert.js'
import type { ReleaseDownloadService } from '../../lib/release-download-service.js'
import { slugify } from './shared.js'

const AUDIO_EXTS = new Set(['.wav', '.mp3', '.flac', '.ogg', '.opus', '.m4a', '.aac', '.aiff', '.aif'])
const TRACK_FILE_RE = /\.(wav|mp3|flac|ogg|opus|m4a|aac|aiff|aif)$/i
const COVER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff', '.bmp'])
const COVER_FILE_RE = /^cover.*\.(jpe?g|png|webp|avif|tiff|bmp)$/i
const RELEASE_TYPES = ['lp', 'ep', 'single', 'remaster', 'unrelease', 'demo', 'album']
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/

type FlatTrackMeta = {
  file?: string
  index?: number
  title?: string
  duration?: number
}

type FlatMeta = {
  title?: string
  slug?: string
  artist?: string
  date?: string
  cover?: string
  notes?: string
  description?: string
  releaseType?: string
  genre?: string | { en?: string; ru?: string }
  genres?: { main?: string[]; sub?: string[] }
  links?: { bandcamp?: string | null; soundcloud?: string | null }
  tracks?: FlatTrackMeta[]
}

type TrackOverride = { previewable?: boolean; isMain?: boolean; title?: string; artist?: string; album?: string }
type TrackMetaMap = Record<string, TrackOverride>

function sortTracks(files: string[]): string[] {
  return files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

function stripTrackPrefix(value: string): string {
  let out = value
  for (let i = 0; i < 6; i++) {
    const next = out.replace(/^(\d+__)+/, '')
    if (next === out) break
    out = next
  }
  return out.replace(/^\d+\s*[-_.]\s*/, '').trim() || value
}

function trackTitleFromFile(file: string): string {
  const ext = path.extname(file)
  return stripTrackPrefix(path.basename(file, ext))
}

function trackIdentity(file: string): string {
  const ext = path.extname(file)
  return stripTrackPrefix(path.basename(file, ext)).toLowerCase().replace(/\s+/g, ' ')
}

function dateSortValue(value: string | null | undefined): number {
  if (!value) return 0
  const dmY = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim())
  const parsed = dmY ? Date.parse(`${dmY[3]}-${dmY[2]}-${dmY[1]}T00:00:00Z`) : Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

async function readJsonObject(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf-8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function readText(filePath: string): Promise<string> {
  return readFile(filePath, 'utf-8').catch(() => '')
}

async function readMeta(dir: string): Promise<FlatMeta> {
  const raw = await readJsonObject(path.join(dir, 'meta.json')).catch(() => null)
  return (raw ?? {}) as FlatMeta
}

async function writeMeta(dir: string, meta: FlatMeta): Promise<void> {
  await writeFile(path.join(dir, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`, 'utf-8')
}

async function readTrackMeta(dir: string): Promise<TrackMetaMap> {
  const raw = await readJsonObject(path.join(dir, '.track-meta.json'))
  if (!raw) return {}
  const nested = raw.tracks
  return (nested && typeof nested === 'object' ? nested : raw) as TrackMetaMap
}

async function writeTrackMeta(dir: string, meta: TrackMetaMap): Promise<void> {
  const file = path.join(dir, '.track-meta.json')
  if (Object.keys(meta).length === 0) {
    await rm(file, { force: true }).catch(() => {})
    return
  }
  await writeFile(file, `${JSON.stringify({ tracks: meta }, null, 2)}\n`, 'utf-8')
}

async function removeReleaseFromManifest(manifestPath: string, slug: string) {
  try {
    const raw = await readFile(manifestPath, 'utf-8')
    const manifest = JSON.parse(raw) as { releases?: Array<{ slug: string }> } & Record<string, unknown>
    if (!Array.isArray(manifest.releases)) return
    const next = manifest.releases.filter((entry) => entry.slug !== slug)
    if (next.length === manifest.releases.length) return
    const tmpPath = `${manifestPath}.tmp`
    await writeFile(tmpPath, `${JSON.stringify({ ...manifest, releases: next }, null, 2)}\n`, 'utf-8')
    await rename(tmpPath, manifestPath)
  } catch (err) {
    console.error('Failed to remove unrelease from manifest', err)
  }
}

async function uniqueFilePath(dir: string, desired: string, reserved: Set<string>): Promise<string> {
  const ext = path.extname(desired)
  const stem = path.basename(desired, ext)
  let candidate = desired
  for (let n = 2; n < 1000; n++) {
    try {
      if (!reserved.has(candidate)) await access(path.join(dir, candidate))
      candidate = `${stem}-${n}${ext}`
    } catch {
      return candidate
    }
  }
  return `${stem}-${Date.now()}${ext}`
}

function normalizeLinks(input: unknown, existing: Record<string, string | null> = {}): Record<string, string | null> {
  const next: Record<string, string | null> = { ...existing }
  if (!input || typeof input !== 'object') return next
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!key || key.length > 64) continue
    if (value === null || value === undefined) next[key] = null
    else if (typeof value === 'string') next[key] = value.trim() || null
  }
  return next
}

function normalizeGenres(input: unknown): { main: string[]; sub: string[] } {
  if (!input || typeof input !== 'object') return { main: [], sub: [] }
  const g = input as { main?: unknown; sub?: unknown }
  return {
    main: Array.isArray(g.main) ? g.main.map(String).filter(Boolean) : [],
    sub: Array.isArray(g.sub) ? g.sub.map(String).filter(Boolean) : [],
  }
}

export function createAdminFlatUnreleasesRouter({
  releaseService,
  root,
  manifestPath,
  guard = requireAdmin,
  generateEnv,
}: {
  releaseService: ReleaseDownloadService
  root: string
  manifestPath: string
  guard?: RequestHandler
  generateEnv?: Record<string, string>
}) {
  const RELEASES_ROOT = root
  const mediaRelDir = 'unreleases'
  const spawnRebuildFor = () => spawnRebuild(generateEnv)
  const router = express.Router()

  async function allReleaseDirs() {
    const dirents = await readdir(RELEASES_ROOT, { withFileTypes: true }).catch(() => [])
    return dirents.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name)
  }

  async function findReleaseDir(slug: string): Promise<{ dir: string; dirName: string; meta: FlatMeta } | null> {
    const clean = path.basename(String(slug || '').trim())
    if (!clean || !SLUG_RE.test(clean)) return null
    for (const dirName of await allReleaseDirs()) {
      const dir = path.join(RELEASES_ROOT, dirName)
      const meta = await readMeta(dir)
      const derivedSlug = String(meta.slug || '').trim() || slugify(dirName)
      if (derivedSlug === clean || dirName === clean) return { dir, dirName, meta }
    }
    return null
  }

  async function slugTaken(slug: string): Promise<boolean> {
    try {
      await access(path.join(RELEASES_ROOT, slug))
      return true
    } catch {
      /* not a directory name */
    }
    for (const dirName of await allReleaseDirs()) {
      if (dirName === slug) return true
      const meta = await readMeta(path.join(RELEASES_ROOT, dirName))
      if ((String(meta.slug || '').trim() || slugify(dirName)) === slug) return true
    }
    return false
  }

  async function listTracks(dir: string, meta: FlatMeta) {
    const dirents = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const files = dirents
      .filter((entry) => entry.isFile() && TRACK_FILE_RE.test(entry.name))
      .map((entry) => entry.name)
    const metaTracks = (Array.isArray(meta.tracks) ? meta.tracks : []).filter(
      (entry): entry is FlatTrackMeta => Boolean(entry && typeof entry.file === 'string'),
    )
    const metaByFile = new Map<string, { entry: FlatTrackMeta; pos: number }>()
    metaTracks.forEach((entry, pos) => {
      if (entry.file) metaByFile.set(entry.file, { entry, pos })
    })
    files.sort((a, b) => {
      const ma = metaByFile.get(a)
      const mb = metaByFile.get(b)
      if (ma && mb) {
        const ai = Number(ma.entry.index)
        const bi = Number(mb.entry.index)
        if (Number.isFinite(ai) && Number.isFinite(bi) && ai !== bi) return ai - bi
        return ma.pos - mb.pos
      }
      if (ma) return -1
      if (mb) return 1
      return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    })
    const overrides = await readTrackMeta(dir)
    return files.map((filename) => {
      const override = overrides[filename] ?? overrides[`source/${filename}`] ?? {}
      const metaTitle = metaByFile.get(filename)?.entry.title
      return {
        filename,
        title: override.title || metaTitle || trackTitleFromFile(filename),
        previewable: override.previewable !== false,
        isMain: override.isMain === true,
      }
    })
  }

  async function readReleaseView(dir: string, dirName: string, meta: FlatMeta) {
    const slug = String(meta.slug || '').trim() || slugify(dirName)
    const tracks = await listTracks(dir, meta)
    const files = await readdir(dir).catch(() => [] as string[])
    const coverName = String(meta.cover || '').trim()
    let coverFile = ''
    if (coverName) {
      try {
        const info = await stat(path.join(dir, coverName))
        if (info.isFile()) coverFile = coverName
      } catch {
        /* missing cover */
      }
    }
    if (!coverFile) {
      coverFile = files.filter((f) => /^cover\.(jpe?g|png|webp|avif|tiff|bmp)$/i.test(f)).sort()[0] || ''
    }
    const base = coverFile ? path.basename(coverFile, path.extname(coverFile)) : 'cover'
    const coverPreviewFile =
      files.find((f) => f === `${base}-preview.webp`) || files.find((f) => f === 'cover-preview.webp') || ''
    const coverUrl = coverFile
      ? `/media/${mediaRelDir}/${encodeURIComponent(dirName)}/${encodeURIComponent(coverFile)}`
      : null
    const coverPreviewUrl = coverPreviewFile
      ? `/media/${mediaRelDir}/${encodeURIComponent(dirName)}/${encodeURIComponent(coverPreviewFile)}`
      : null
    const notes = (await readText(path.join(dir, 'notes', 'notes'))).trim() || String(meta.notes || meta.description || '')
    const releaseDate =
      String(meta.date || '').trim() || (await readText(path.join(dir, '.release-date'))).trim() || null
    const releaseType =
      String(meta.releaseType || '').trim() || (await readText(path.join(dir, '.release-type'))).trim() || 'album'
    const hidden = (await readText(path.join(dir, '.release-hidden'))).trim() === 'true'
    const linksRaw = await readJsonObject(path.join(dir, '.links'))
    const links = normalizeLinks(linksRaw ?? meta.links ?? {})
    const genreRaw = await readJsonObject(path.join(dir, '.genre'))
    const genres = normalizeGenres(genreRaw ?? meta.genres ?? {})
    return {
      slug,
      albumName: String(meta.title || (await readText(path.join(dir, '.album-name'))).trim() || dirName),
      tracks,
      coverUrl,
      coverPreviewUrl,
      notes,
      releaseDate,
      releaseType,
      hidden,
      links,
      genres,
    }
  }

  router.get('/', guard, async (_req, res) => {
    try {
      const releases = []
      for (const dirName of await allReleaseDirs()) {
        const dir = path.join(RELEASES_ROOT, dirName)
        const meta = await readMeta(dir)
        const view = await readReleaseView(dir, dirName, meta)
        if (view.tracks.length === 0 && Object.keys(meta).length === 0) continue
        releases.push(view)
      }
      releases.sort(
        (a, b) =>
          dateSortValue(b.releaseDate) - dateSortValue(a.releaseDate) ||
          String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) ||
          a.slug.localeCompare(b.slug),
      )
      return res.status(200).json({ ok: true, releases })
    } catch (err) {
      console.error('admin unreleases list failed', err)
      return res.status(500).json({ error: 'Unable to list unreleases' })
    }
  })

  router.post('/', enforceSameOrigin, guard, async (req, res) => {
    const albumName = typeof req.body?.albumName === 'string' ? req.body.albumName.trim() : ''
    if (!albumName) return res.status(400).json({ error: 'albumName is required' })
    const releaseType = typeof req.body?.releaseType === 'string' && RELEASE_TYPES.includes(req.body.releaseType)
      ? req.body.releaseType
      : 'album'
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : ''
    const releaseDate = typeof req.body?.releaseDate === 'string' ? req.body.releaseDate.trim() : ''
    const artist = typeof req.body?.artist === 'string' && req.body.artist.trim() ? req.body.artist.trim() : 'D7TUN6'
    const hidden = req.body?.hidden === true
    const links = normalizeLinks(req.body?.links)
    const genres = normalizeGenres(req.body?.genres)
    const baseSlug = slugify(albumName).slice(0, 80) || 'unreleased'
    let slug = baseSlug
    for (let n = 2; n < 1000; n++) {
      if (!(await slugTaken(slug))) break
      slug = `${baseSlug}-${n}`
    }
    if (await slugTaken(slug)) return res.status(409).json({ error: 'Release with this name already exists' })
    const dir = path.join(RELEASES_ROOT, slug)
    try {
      await mkdir(dir, { recursive: true })
      const nowDate = releaseDate || new Date().toISOString().slice(0, 10)
      const meta: FlatMeta = {
        title: albumName,
        slug,
        artist,
        date: nowDate,
        notes,
        releaseType,
        cover: '',
        genres,
        links,
        tracks: [],
      }
      await writeMeta(dir, meta)
      await writeFile(path.join(dir, '.album-name'), albumName, 'utf-8')
      await writeFile(path.join(dir, '.artist'), artist, 'utf-8')
      await writeFile(path.join(dir, '.release-date'), nowDate, 'utf-8')
      await writeFile(path.join(dir, '.release-type'), releaseType, 'utf-8')
      if (hidden) await writeFile(path.join(dir, '.release-hidden'), 'true', 'utf-8')
      await writeFile(path.join(dir, '.links'), JSON.stringify(links), 'utf-8')
      await writeFile(path.join(dir, '.genre'), JSON.stringify(genres), 'utf-8')
      if (notes) {
        await mkdir(path.join(dir, 'notes'), { recursive: true })
        await writeFile(path.join(dir, 'notes', 'notes'), notes, 'utf-8')
      }
      spawnRebuildFor()
      return res.status(200).json({ ok: true, slug })
    } catch (err) {
      console.error('admin unrelease create failed', err)
      await rm(dir, { recursive: true, force: true }).catch(() => {})
      return res.status(500).json({ error: 'Unable to create unrelease' })
    }
  })

  router.post('/:slug/cover', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) return res.status(400).json({ error: 'Expected multipart/form-data' })

    let tempPath = ''
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false
        const done = (err?: Error) => {
          if (settled) return
          settled = true
          if (err) reject(err)
          else resolve()
        }
        const bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: 50 * 1024 * 1024 } })
        bb.on('file', (_field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          const ext = path.extname(info.filename).toLowerCase()
          if (!COVER_EXTS.has(ext)) {
            stream.resume()
            return
          }
          tempPath = path.join(album.dir, `.cover-upload-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`)
          const ws = createWriteStream(tempPath)
          stream.on('error', done)
          ws.on('error', done)
          ws.on('finish', () => done())
          stream.pipe(ws)
        })
        bb.on('error', (err: Error) => done(err))
        bb.on('finish', () => {
          if (!tempPath) done(new Error('No valid image file received'))
        })
        req.pipe(bb)
      })
      if (!tempPath) return res.status(400).json({ error: 'No valid image file received' })
      const webpName = 'cover.webp'
      const previewName = 'cover-preview.webp'
      const webpTmp = path.join(album.dir, `.cover-webp-${Date.now()}.tmp`)
      const previewTmp = path.join(album.dir, `.cover-preview-${Date.now()}.tmp`)
      await sharp(tempPath).webp({ quality: 85 }).toFile(webpTmp)
      await sharp(tempPath).resize(400).webp({ quality: 70 }).toFile(previewTmp)
      await rename(webpTmp, path.join(album.dir, webpName))
      await rename(previewTmp, path.join(album.dir, previewName))
      await rm(tempPath, { force: true }).catch(() => {})
      const existing = await readdir(album.dir).catch(() => [] as string[])
      for (const f of existing) {
        if (f === webpName || f === previewName) continue
        if (COVER_FILE_RE.test(f)) await rm(path.join(album.dir, f), { force: true }).catch(() => {})
      }
      album.meta.cover = webpName
      await writeMeta(album.dir, album.meta)
      releaseService.invalidateCache(album.meta.slug || slug || album.dirName)
      spawnRebuildFor()
      return res.json({
        ok: true,
        coverUrl: `/media/${mediaRelDir}/${encodeURIComponent(album.dirName)}/${webpName}`,
        coverPreviewUrl: `/media/${mediaRelDir}/${encodeURIComponent(album.dirName)}/${previewName}`,
      })
    } catch (err) {
      if (tempPath) await rm(tempPath, { force: true }).catch(() => {})
      console.error('admin unrelease cover upload failed', err)
      return res.status(500).json({ error: 'Unable to upload cover' })
    }
  })

  router.delete('/:slug/cover', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    try {
      const files = await readdir(album.dir).catch(() => [] as string[])
      for (const f of files) {
        if (COVER_FILE_RE.test(f)) await rm(path.join(album.dir, f), { force: true }).catch(() => {})
      }
      delete album.meta.cover
      await writeMeta(album.dir, album.meta)
      releaseService.invalidateCache(album.meta.slug || slug || album.dirName)
      spawnRebuildFor()
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin unrelease cover delete failed', err)
      return res.status(500).json({ error: 'Unable to delete cover' })
    }
  })

  router.post('/:slug/tracks', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) return res.status(400).json({ error: 'Expected multipart/form-data' })

    type UploadRecord = {
      tempPath: string
      desiredName: string
      title: string
      index: number
      replace: boolean
    }
    const records: UploadRecord[] = []
    let nextOrder = 0
    let flagPreviewable: boolean | undefined
    let flagIsMain: boolean | undefined

    try {
      await new Promise<void>((resolve, reject) => {
        const bb = busboy({ headers: req.headers, limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 500 } })
        const pending: Promise<void>[] = []
        bb.on('field', (name: string, val: string) => {
          if (name === 'order') {
            const parsed = parseInt(val, 10)
            if (Number.isFinite(parsed)) nextOrder = Math.max(nextOrder, parsed)
          } else if (name === 'previewable') {
            flagPreviewable = val === 'true'
          } else if (name === 'isMain') {
            flagIsMain = val === 'true'
          }
        })
        bb.on('file', (field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          const original = path.basename(info.filename || 'track')
          const originalExt = path.extname(original)
          const ext = originalExt.toLowerCase()
          if (!AUDIO_EXTS.has(ext)) {
            stream.resume()
            return
          }
          const isReplace = field === 'file'
          const base = isReplace
            ? path.basename(original, originalExt)
            : stripTrackPrefix(path.basename(original, originalExt)) || 'track'
          let record: UploadRecord
          if (isReplace) {
            record = {
              tempPath: '',
              desiredName: original,
              title: base,
              index: 0,
              replace: true,
            }
          } else {
            const orderIndex = nextOrder + 1
            nextOrder++
            record = {
              tempPath: '',
              desiredName: `${String(orderIndex).padStart(2, '0')} - ${base}${originalExt}`,
              title: base,
              index: orderIndex,
              replace: false,
            }
          }
          const tempPath = path.join(album.dir, `.upload-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`)
          record.tempPath = tempPath
          records.push(record)
          const ws = createWriteStream(tempPath)
          stream.pipe(ws)
          pending.push(
            new Promise<void>((resolveFile, rejectFile) => {
              ws.on('finish', resolveFile)
              ws.on('error', rejectFile)
              stream.on('error', rejectFile)
            }),
          )
        })
        bb.on('error', reject)
        bb.on('finish', () => Promise.all(pending).then(() => resolve()).catch(reject))
        req.pipe(bb)
      })

      if (records.length === 0) return res.status(400).json({ error: 'No valid audio files received' })
      const tracks = (Array.isArray(album.meta.tracks) ? album.meta.tracks : [])
        .filter((t): t is FlatTrackMeta => Boolean(t && typeof t.file === 'string'))
        .map((t) => ({ ...t }))
      const reserved = new Set(tracks.map((t) => t.file as string))
      const finalSaved: string[] = []
      for (const record of records) {
        let finalName = record.desiredName
        if (!record.replace) {
          finalName = await uniqueFilePath(album.dir, finalName, reserved)
          reserved.add(finalName)
        } else {
          reserved.add(finalName)
        }
        await rename(record.tempPath, path.join(album.dir, finalName))
        record.desiredName = finalName
        finalSaved.push(finalName)
        const existingIdx = tracks.findIndex((t) => t.file === finalName)
        if (existingIdx >= 0) {
          tracks[existingIdx] = {
            ...tracks[existingIdx],
            file: finalName,
            title: tracks[existingIdx].title || record.title,
            index: tracks[existingIdx].index ?? record.index ?? tracks.length + 1,
          }
        } else {
          tracks.push({
            file: finalName,
            title: record.title,
            index: record.index || tracks.length + 1,
          })
        }
      }
      album.meta.tracks = tracks
      await writeMeta(album.dir, album.meta)
      if (flagPreviewable !== undefined || flagIsMain !== undefined) {
        const overrides = await readTrackMeta(album.dir)
        for (const record of records) {
          const cur = overrides[record.desiredName] ?? overrides[`source/${record.desiredName}`] ?? {}
          overrides[record.desiredName] = {
            ...cur,
            ...(flagPreviewable !== undefined ? { previewable: flagPreviewable } : {}),
            ...(flagIsMain !== undefined ? { isMain: flagIsMain } : {}),
          }
          delete overrides[`source/${record.desiredName}`]
        }
        await writeTrackMeta(album.dir, overrides)
      }
      releaseService.invalidateCache(album.meta.slug || slug || album.dirName)
      spawnRebuildFor()
      return res.json({ ok: true, files: finalSaved })
    } catch (err) {
      console.error('admin unrelease tracks upload failed', err)
      for (const record of records) await rm(record.tempPath, { force: true }).catch(() => {})
      return res.status(500).json({ error: 'Unable to upload tracks' })
    }
  })

  router.post('/:slug/tracks/reorder', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    const order = Array.isArray(req.body?.order) ? req.body.order.map((v: unknown) => String(v)) : []
    if (order.length === 0) return res.status(400).json({ error: 'Order array required' })
    try {
      const entries = await readdir(album.dir, { withFileTypes: true }).catch(() => [])
      const files = entries.filter((e) => e.isFile() && TRACK_FILE_RE.test(e.name)).map((e) => e.name)
      if (files.length === 0) return res.status(400).json({ error: 'No tracks to reorder' })

      const ordered: string[] = []
      const used = new Set<string>()
      for (const raw of order) {
        if (!raw || raw.includes('..')) continue
        const filename = path.basename(raw.replace(/^.*[/\\]/, ''))
        if (!filename || used.has(filename)) continue
        const match =
          files.find((f) => f === filename) ||
          files.find((f) => !used.has(f) && trackIdentity(f) === trackIdentity(filename))
        if (!match) continue
        used.add(match)
        ordered.push(match)
      }
      for (const file of sortTracks(files.filter((f) => !used.has(f)))) ordered.push(file)

      const plannedNames = new Set<string>()
      const plan = ordered.map((oldName, index) => {
        const ext = path.extname(oldName)
        const base = stripTrackPrefix(path.basename(oldName, ext)) || path.basename(oldName, ext)
        let newName = `${String(index + 1).padStart(2, '0')} - ${base}${ext}`
        for (let n = 2; plannedNames.has(newName); n++) {
          newName = `${String(index + 1).padStart(2, '0')} - ${base}-${n}${ext}`
        }
        plannedNames.add(newName)
        return {
          oldName,
          newName,
          tempName: `.reorder-${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
          index: index + 1,
          title: base,
        }
      })
      // Two-phase rename through unique temp names so swaps and rotations
      // can never collide or lose the old->new mapping.
      for (const item of plan) {
        await rename(path.join(album.dir, item.oldName), path.join(album.dir, item.tempName))
      }
      for (const item of plan) {
        await rename(path.join(album.dir, item.tempName), path.join(album.dir, item.newName))
      }

      const oldToNew = new Map(plan.map((p) => [p.oldName, p.newName]))
      const tracks = (Array.isArray(album.meta.tracks) ? album.meta.tracks : []).filter(
        (t): t is FlatTrackMeta => Boolean(t && typeof t.file === 'string'),
      )
      const byFile = new Map(tracks.map((t) => [t.file as string, t]))
      const nextTracks: FlatTrackMeta[] = plan.map((p) => {
        const prev = byFile.get(p.oldName)
        return {
          ...(prev || {}),
          file: p.newName,
          title: prev?.title || p.title,
          index: p.index,
        }
      })
      for (const t of tracks) {
        if (!oldToNew.has(t.file as string)) nextTracks.push({ ...t, index: nextTracks.length + 1 })
      }
      album.meta.tracks = nextTracks
      await writeMeta(album.dir, album.meta)

      const overrides = await readTrackMeta(album.dir)
      const nextOverrides: TrackMetaMap = {}
      for (const [key, value] of Object.entries(overrides)) {
        const sourcePrefix = key.startsWith('source/')
        const cleanKey = key.replace(/^source\//, '')
        const mapped = oldToNew.get(cleanKey) || cleanKey
        nextOverrides[sourcePrefix ? `source/${mapped}` : mapped] = value
      }
      await writeTrackMeta(album.dir, nextOverrides)
      releaseService.invalidateCache(album.meta.slug || slug || album.dirName)
      spawnRebuildFor()
      return res.json({ ok: true, message: 'Track order saved' })
    } catch (err) {
      console.error('admin unrelease tracks reorder failed', err)
      return res.status(500).json({ error: 'Unable to reorder tracks' })
    }
  })

  router.patch('/:slug', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    const meta = album.meta
    try {
      if (typeof req.body?.albumName === 'string' && req.body.albumName.trim()) {
        const value = req.body.albumName.trim()
        meta.title = value
        await writeFile(path.join(album.dir, '.album-name'), value, 'utf-8')
      }
      if (typeof req.body?.notes === 'string') {
        const notes = req.body.notes
        meta.notes = notes
        await mkdir(path.join(album.dir, 'notes'), { recursive: true })
        await writeFile(path.join(album.dir, 'notes', 'notes'), notes, 'utf-8')
      }
      if (typeof req.body?.releaseType === 'string') {
        const value = req.body.releaseType.trim() || 'album'
        meta.releaseType = value
        await writeFile(path.join(album.dir, '.release-type'), value, 'utf-8')
      }
      if (typeof req.body?.releaseDate === 'string') {
        const value = req.body.releaseDate.trim()
        meta.date = value
        if (value) await writeFile(path.join(album.dir, '.release-date'), value, 'utf-8')
        else await rm(path.join(album.dir, '.release-date'), { force: true }).catch(() => {})
      }
      if (req.body?.hidden !== undefined) {
        if (Boolean(req.body.hidden)) await writeFile(path.join(album.dir, '.release-hidden'), 'true', 'utf-8')
        else await rm(path.join(album.dir, '.release-hidden'), { force: true }).catch(() => {})
      }
      if (req.body?.links && typeof req.body.links === 'object') {
        const merged = normalizeLinks(req.body.links, { ...(meta.links || {}) })
        meta.links = merged
        await writeFile(path.join(album.dir, '.links'), JSON.stringify(merged), 'utf-8')
      }
      if (req.body?.genres && typeof req.body.genres === 'object') {
        const normalized = normalizeGenres(req.body.genres)
        meta.genres = normalized
        await writeFile(path.join(album.dir, '.genre'), JSON.stringify(normalized), 'utf-8')
      }
      if (req.body?.trackMeta && typeof req.body.trackMeta === 'object') {
        const next: TrackMetaMap = {}
        for (const [file, value] of Object.entries(req.body.trackMeta as Record<string, TrackOverride>)) {
          if (!file || file.includes('..') || path.basename(file) !== file) continue
          next[file] = {
            ...(value || {}),
            previewable: (value?.previewable ?? true) !== false,
            isMain: value?.isMain === true,
          }
        }
        await writeTrackMeta(album.dir, next)
      }
      if (Array.isArray(req.body?.trackDeletes)) {
        const extras = await readdir(album.dir).catch(() => [] as string[])
        const diskFiles = extras.filter((f) => TRACK_FILE_RE.test(f))
        const overrides = await readTrackMeta(album.dir)
        const deletes = new Set<string>()
        for (const raw of req.body.trackDeletes as unknown[]) {
          if (typeof raw !== 'string' || !raw || raw.includes('..')) continue
          const filename = path.basename(raw)
          if (!TRACK_FILE_RE.test(filename)) continue
          const match = diskFiles.includes(filename)
            ? filename
            : diskFiles.find((f) => trackIdentity(f) === trackIdentity(filename))
          if (match) {
            await rm(path.join(album.dir, match), { force: true }).catch(() => {})
            deletes.add(match)
            delete overrides[match]
            delete overrides[`source/${match}`]
          }
          deletes.add(filename)
          delete overrides[filename]
          delete overrides[`source/${filename}`]
        }
        if (Array.isArray(meta.tracks)) {
          meta.tracks = meta.tracks
            .filter((t) => !t?.file || !deletes.has(t.file))
            .map((t, i) => ({ ...t, index: i + 1 }))
        }
        await writeTrackMeta(album.dir, overrides)
      }
      if (req.body?.trackRenames && typeof req.body.trackRenames === 'object') {
        const renames = req.body.trackRenames as Record<string, string>
        const overrides = await readTrackMeta(album.dir)
        const nextOverrides: TrackMetaMap = { ...overrides }
        for (const [oldRaw, newRaw] of Object.entries(renames)) {
          if (typeof oldRaw !== 'string' || typeof newRaw !== 'string') continue
          if (!oldRaw || !newRaw || oldRaw.includes('..') || newRaw.includes('..')) continue
          const oldName = path.basename(oldRaw)
          let target = path.basename(newRaw)
          if (!path.extname(target)) target = `${target}${path.extname(oldName)}`
          if (!TRACK_FILE_RE.test(target)) continue
          if (target === oldName) continue
          await rename(path.join(album.dir, oldName), path.join(album.dir, target)).catch(() => {})
          if (Array.isArray(meta.tracks)) {
            const found = meta.tracks.find((t) => t?.file === oldName)
            if (found) found.file = target
          }
          const prefix = oldRaw.startsWith('source/') ? 'source/' : ''
          const cur = nextOverrides[oldRaw] ?? nextOverrides[oldName] ?? nextOverrides[`source/${oldName}`]
          delete nextOverrides[oldRaw]
          delete nextOverrides[oldName]
          delete nextOverrides[`source/${oldName}`]
          if (cur) nextOverrides[`${prefix}${target}`] = cur
        }
        await writeTrackMeta(album.dir, nextOverrides)
      }
      await writeMeta(album.dir, meta)
      releaseService.invalidateCache(meta.slug || slug || album.dirName)
      spawnRebuildFor()
      return res.status(200).json({ ok: true, slug: meta.slug || slug || album.dirName })
    } catch (err) {
      console.error('admin unrelease patch failed', err)
      return res.status(500).json({ error: 'Unable to update release' })
    }
  })

  router.post('/regenerate-all', enforceSameOrigin, guard, async (_req, res) => {
    try {
      const jobId = await releaseService.startRegenerateAllJob()
      return res.status(200).json({ ok: true, jobId })
    } catch (err) {
      console.error('admin unreleases regenerate-all failed', err)
      return res.status(500).json({ error: 'Unable to start regeneration' })
    }
  })

  router.post('/regenerate-manifest', enforceSameOrigin, guard, async (_req, res) => {
    try {
      const jobId = await releaseService.startRegenerateManifestJob()
      return res.status(200).json({ ok: true, jobId })
    } catch (err) {
      console.error('admin unreleases regenerate-manifest failed', err)
      return res.status(500).json({ error: 'Unable to regenerate manifest' })
    }
  })

  router.delete('/:slug', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const album = await findReleaseDir(slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    try {
      const effectiveSlug = String(album.meta.slug || '').trim() || slugify(album.dirName)
      releaseService.removeRelease(effectiveSlug)
      await rm(album.dir, { recursive: true, force: true })
      await removeReleaseFromManifest(manifestPath, effectiveSlug)
      spawnRebuildFor()
      return res.status(200).json({ ok: true })
    } catch (err) {
      console.error('admin unrelease delete failed', err)
      return res.status(500).json({ error: 'Unable to delete release' })
    }
  })

  return router
}
