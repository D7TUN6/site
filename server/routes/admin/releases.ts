import { mkdir, readdir, readFile, rename, rm, writeFile, access } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import busboy from 'busboy'
import express from 'express'
import type { RequestHandler } from 'express'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { requireAdmin } from '../../middleware/require-auth.js'
import { ROOT, slugify } from './shared.js'
import { processCoverImage, convertAudioToHls, spawnRebuild, IMAGE_CONVERT_EXTS } from '../../lib/media-convert.js'
import type { ReleaseDownloadService } from '../../lib/release-download-service.js'

const MDX_DIR = (lang: string) => path.join(ROOT, 'content', 'mdx', lang, 'releases')

const AUDIO_EXTS = new Set(['.wav', '.mp3', '.flac', '.ogg', '.m4a', '.aac', '.aiff', '.opus'])

const RELEASE_TYPES = ['lp', 'ep', 'single', 'remaster', 'unrelease', 'demo', 'album']

const MUSIC_ROOT = path.join(ROOT, 'public', 'media', 'music')
const MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'release-manifest.json')
const COVER_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff', '.bmp'])
const TRACK_FILE_RE = /\.(wav|mp3|flac|ogg|m4a|aac|aiff|opus)$/i
const TMP_DIR = path.join(ROOT, 'tmp')
const ALBUM_NAME_FILE = '.album-name'

// Album titles may contain path separators ("wbunn/bbunn"). Those must never
// become nested release directories, so the folder gets a safe name and the
// real title is stored in .album-name.
function releaseDirName(albumName: string): string {
  const withoutControls = [...albumName]
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0
      return code > 0x1f && code !== 0x7f
    })
    .join('')
  return withoutControls
    .replace(/[/\\]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim()
}

async function readAlbumName(dir: string, fallback: string): Promise<string> {
  try {
    const value = (await readFile(path.join(dir, ALBUM_NAME_FILE), 'utf-8')).trim()
    return value || fallback
  } catch {
    return fallback
  }
}

async function releaseHasContent(dir: string): Promise<boolean> {
  const source = await readdir(path.join(dir, 'tracks', 'source')).catch(() => [] as string[])
  if (source.some((f) => TRACK_FILE_RE.test(f))) return true
  const stream = await readdir(path.join(dir, 'tracks', 'stream')).catch(() => [] as string[])
  if (stream.length > 0) return true
  const cover = await readdir(path.join(dir, 'cover')).catch(() => [] as string[])
  if (cover.some((f) => COVER_EXTS.has(path.extname(f).toLowerCase()))) return true
  return false
}

// Collapse accumulated ordering prefixes ("1__1__001__foo" -> "foo").
function stripOrderPrefixes(stem: string): string {
  let value = stem
  for (let i = 0; i < 6; i++) {
    const next = value.replace(/^(\d+__)+/, '')
    if (next === value) break
    value = next
  }
  return value.trim()
}

function canonicalTrackKey(name: string): string {
  const dashed = stripOrderPrefixes(name.replace(/\.[^.]+$/, '').trim())
    .replace(/^\d+\s*[-_.]\s*/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
  let start = 0
  while (start < dashed.length && dashed[start] === '-') start++
  let end = dashed.length
  while (end > start && dashed[end - 1] === '-') end--
  return dashed.slice(start, end)
}

function sortTracks(files: string[]): string[] {
  return files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
}

async function readJsonObject(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf-8'))
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null
  } catch {
    return null
  }
}

// Remove a release from the public manifest immediately so a delete is visible
// without waiting for the debounced rebuild to finish.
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
    console.error('Failed to remove release from manifest', err)
  }
}

// Ensure tmp dir exists
mkdir(TMP_DIR, { recursive: true }).catch(() => {})

async function readManifest(manifestPath: string) {
  try {
    const raw = await readFile(manifestPath, 'utf-8')
    const manifest = JSON.parse(raw) as { releases?: Array<{ slug: string; tracks?: Array<{ sourceUrl?: string; streamUrl?: string; title?: string }>; coverUrl?: string; coverPreviewUrl?: string; releaseDate?: string; releaseType?: string }> }
    return Array.isArray(manifest.releases) ? manifest.releases : []
  } catch { return [] }
}

async function getAlbumDir(root: string, slug: string): Promise<{ dir: string; name: string } | null> {
  const dirents = await readdir(root, { withFileTypes: true }).catch(() => [])
  const existing = dirents.find((d) => d.isDirectory() && slugify(d.name) === slug)
  return existing ? { dir: path.join(root, existing.name), name: existing.name } : null
}

async function writeReleaseMdx(
  slug: string,
  albumDir: string,
  opts: { manifestPath: string; mediaRelDir: string },
) {
  if (opts.mediaRelDir !== 'music') return
  const manifestReleases = await readManifest(opts.manifestPath)
  const mRelease = manifestReleases.find(r => r.slug === slug)
  if (!mRelease) return

  const albumName = await readAlbumName(albumDir, path.basename(albumDir))

  let coverUrl = `/media/${opts.mediaRelDir}/${albumName}/cover/cover.jpg`
  try {
    const files = await readdir(path.join(albumDir, 'cover'))
    const webp = files.find(f => f.endsWith('.webp') && !f.startsWith('cover-preview'))
    if (webp) coverUrl = `/media/${opts.mediaRelDir}/${albumName}/cover/${webp}`
  } catch {}

  let notes = ''
  try { notes = await readFile(path.join(albumDir, 'notes', 'notes'), 'utf-8') } catch {}

  const tracks = (mRelease.tracks ?? []).map((t, i) => ({
    index: i + 1,
    title: t.title ?? '',
    url: t.sourceUrl ?? '',
    streamUrl: t.streamUrl || t.sourceUrl || '',
  }))

  const trackJson = JSON.stringify(tracks.map(t => ({
    title: t.title,
    url: t.streamUrl || t.url,
  })), null, 2)

  function mdxContent(lang: string, genre: string, backText: string, notesTitle: string): string {
    const back = '/en/arts'
    const escapedNotes = notes.replace(/\\|`/g, (ch) => '\\' + ch)
    const date = mRelease?.releaseDate ?? ''
    return `import ReleasePlayer from "@/components/ReleasePlayer.vue";

[← ${backText}](${back})

# ${albumName}

<ReleasePlayer albumSlug={"${slug}"} artist="D7TUN6" albumTitle={"${albumName.replace(/\\|"/g, (ch) => '\\' + ch)}"} coverUrl={"${coverUrl}"} releaseDate={"${date}"} genre={"${genre}"} tracks={${trackJson}} />

<div class="release-notes">

## ${notesTitle}

\`\`\`text
${escapedNotes}
\`\`\`

</div>
`
  }

  const mdxEn = mdxContent('en', 'Electronic', 'Back to Discography', 'Notes')
  await mkdir(MDX_DIR('en'), { recursive: true })
  await writeFile(path.join(MDX_DIR('en'), `${path.basename(slug)}.mdx`), mdxEn, 'utf-8')
}

export function createAdminReleasesRouter({
  releaseService,
  root,
  manifestPath,
  mediaRelDir = 'music',
  guard = requireAdmin,
  generateEnv,
}: {
  releaseService: ReleaseDownloadService
  root: string
  manifestPath: string
  mediaRelDir?: string
  guard?: RequestHandler
  generateEnv?: Record<string, string>
}) {
  const MUSIC_ROOT = root
  const MANIFEST_PATH = manifestPath
  const spawnRebuildFor = () => spawnRebuild(generateEnv)
  const mdxOpts = { manifestPath, mediaRelDir }
  const router = express.Router()

  router.get('/', guard, async (_req, res) => {
    try {
      const manifestReleases = await readManifest(manifestPath)
      const dirents = await readdir(MUSIC_ROOT, { withFileTypes: true }).catch(() => [])
      const releases = await Promise.all(dirents.filter((d) => d.isDirectory()).map(async (d) => {
        const slug = slugify(d.name)
        const mRelease = manifestReleases.find((r) => r.slug === slug)

        // Always read track filenames from disk: the manifest lags behind
        // uploads/renames (and is empty for hidden releases), which made
        // freshly uploaded tracks appear missing. Use the manifest only to
        // recover human-readable titles by matching the source filename.
        const sourceDir = path.join(MUSIC_ROOT, d.name, 'tracks', 'source')
        let files: string[] = []
        try {
          files = sortTracks((await readdir(sourceDir)).filter((f) => TRACK_FILE_RE.test(f)))
        } catch { /* no source dir */ }

        let trackMeta: Record<string, { previewable?: boolean; isMain?: boolean }> = {}
        const metaFile = await readJsonObject(path.join(MUSIC_ROOT, d.name, '.track-meta.json'))
        if (metaFile) {
          const nested = metaFile.tracks
          trackMeta = (nested && typeof nested === 'object' ? nested : metaFile) as Record<string, { previewable?: boolean; isMain?: boolean }>
        }

        const manifestTitles = new Map<string, string>()
        for (const t of mRelease?.tracks ?? []) {
          if (!t.sourceUrl) continue
          let base = ''
          try { base = path.basename(decodeURIComponent(t.sourceUrl)) } catch { base = path.basename(t.sourceUrl) }
          if (base && t.title) manifestTitles.set(base, t.title)
        }

        const tracks = files.map((filename) => {
          const meta = trackMeta[filename] ?? trackMeta[`source/${filename}`] ?? {}
          return {
            filename,
            title: manifestTitles.get(filename) ?? '',
            previewable: meta.previewable !== false,
            isMain: meta.isMain === true,
          }
        })

        // Cover comes from disk so deleting it disappears from the editor
        // immediately instead of lingering in a stale manifest.
        let coverUrl: string | null = null
        let coverPreviewUrl: string | null = null
        const coverDir = path.join(MUSIC_ROOT, d.name, 'cover')
        try {
          const coverFiles = await readdir(coverDir)
          const main = coverFiles.find((f) => f.endsWith('.webp') && !f.startsWith('cover-preview'))
            ?? coverFiles.find((f) => /\.(jpe?g|png|avif)$/i.test(f) && !f.startsWith('cover-preview'))
          if (main) coverUrl = `/media/${mediaRelDir}/${d.name}/cover/${main}`
          const preview = coverFiles.find((f) => f.startsWith('cover-preview'))
          if (preview) coverPreviewUrl = `/media/${mediaRelDir}/${d.name}/cover/${preview}`
        } catch { /* no cover dir */ }

        // Release metadata files are authoritative; fall back to the manifest.
        let releaseDate: string | null = null
        try { releaseDate = (await readFile(path.join(MUSIC_ROOT, d.name, '.release-date'), 'utf-8')).trim() || null } catch {}
        if (!releaseDate) releaseDate = mRelease?.releaseDate ?? null
        let releaseType: string | null = null
        try { releaseType = (await readFile(path.join(MUSIC_ROOT, d.name, '.release-type'), 'utf-8')).trim() || null } catch {}
        if (!releaseType) releaseType = mRelease?.releaseType ?? null

        let genres: { main: string[]; sub: string[] } = { main: [], sub: [] }
        const genreFile = await readJsonObject(path.join(MUSIC_ROOT, d.name, '.genre'))
        if (genreFile) {
          genres = {
            main: Array.isArray(genreFile.main) ? (genreFile.main as unknown[]).map(String).filter(Boolean) : [],
            sub: Array.isArray(genreFile.sub) ? (genreFile.sub as unknown[]).map(String).filter(Boolean) : [],
          }
        }

        const notesPath = path.join(MUSIC_ROOT, d.name, 'notes', 'notes')
        let notes = ''
        try { notes = await readFile(notesPath, 'utf-8') } catch { /* notes file optional */ }
        let isHidden = false
        try { const h = await readFile(path.join(MUSIC_ROOT, d.name, '.release-hidden'), 'utf-8'); isHidden = h.trim() === 'true' } catch {}
        let links: Record<string, string | null> = { spotify: null, yandexMusic: null, bandcamp: null, soundcloud: null }
        try { const l = await readFile(path.join(MUSIC_ROOT, d.name, '.links'), 'utf-8'); const parsed = JSON.parse(l); if (parsed && typeof parsed === 'object') links = { ...links, ...parsed } } catch {}
        return {
          slug, albumName: await readAlbumName(path.join(MUSIC_ROOT, d.name), d.name), tracks,
          coverUrl, coverPreviewUrl,
          notes, releaseDate,
          releaseType: releaseType ?? 'album',
          hidden: isHidden,
          links,
          genres
        }
      }))
      return res.status(200).json({ ok: true, releases })
    } catch (err) {
      console.error('admin releases list failed', err)
      return res.status(500).json({ error: 'Unable to list releases' })
    }
  })

  router.post('/', enforceSameOrigin, guard, async (req, res) => {
    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) {
      // Fallback to JSON for old clients
      const albumName = typeof req.body?.albumName === 'string' ? req.body.albumName.trim() : ''
      if (!albumName) return res.status(400).json({ error: 'albumName is required' })
      const slug = slugify(albumName)
      const dirName = releaseDirName(albumName)
      if (!slug || !dirName) return res.status(400).json({ error: 'Invalid album name' })
      const newDir = path.join(MUSIC_ROOT, dirName)
      try {
        await access(newDir)
        // A failed upload can leave an empty release shell behind. Let the
        // user retry instead of blocking them with a permanent 409.
        if (await releaseHasContent(newDir)) {
          return res.status(409).json({ error: 'Release with this name already exists' })
        }
      } catch { /* ok */ }

      const releaseType = typeof req.body?.releaseType === 'string' && RELEASE_TYPES.includes(req.body.releaseType) ? req.body.releaseType : 'album'
      const notes = typeof req.body?.notes === 'string' ? req.body.notes : ''
      const releaseDate = typeof req.body?.releaseDate === 'string' ? req.body.releaseDate.trim() : ''
      const hidden = req.body?.hidden === true
      const artist = typeof req.body?.artist === 'string' ? req.body.artist.trim() : ''
      const links = req.body?.links && typeof req.body.links === 'object' ? req.body.links as Record<string, string | null> : null
      const genres = req.body?.genres && typeof req.body.genres === 'object' ? req.body.genres as { main?: string[]; sub?: string[] } : null

      try {
        await mkdir(path.join(newDir, 'tracks', 'source'), { recursive: true })
        await mkdir(path.join(newDir, 'tracks', 'stream'), { recursive: true })
        await mkdir(path.join(newDir, 'tracks', 'preview'), { recursive: true })
        await mkdir(path.join(newDir, 'cover'), { recursive: true })
        await mkdir(path.join(newDir, 'playlists'), { recursive: true })
        await mkdir(path.join(newDir, 'notes'), { recursive: true })
        await writeFile(path.join(newDir, ALBUM_NAME_FILE), albumName, 'utf-8')
        if (notes) await writeFile(path.join(newDir, 'notes', 'notes'), notes, 'utf-8')
        if (releaseDate) await writeFile(path.join(newDir, '.release-date'), releaseDate, 'utf-8')
        if (releaseType !== 'album') await writeFile(path.join(newDir, '.release-type'), releaseType, 'utf-8')
        if (hidden) await writeFile(path.join(newDir, '.release-hidden'), 'true', 'utf-8')
        if (artist) await writeFile(path.join(newDir, '.artist'), artist, 'utf-8')
        if (links) await writeFile(path.join(newDir, '.links'), JSON.stringify(links), 'utf-8')
        if (genres) {
          const normalized = {
            main: Array.isArray(genres.main) ? genres.main.map(String).filter(Boolean) : [],
            sub: Array.isArray(genres.sub) ? genres.sub.map(String).filter(Boolean) : [],
          }
          await writeFile(path.join(newDir, '.genre'), JSON.stringify(normalized), 'utf-8')
        }
        spawnRebuildFor()
        writeReleaseMdx(slug, newDir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
        return res.status(200).json({ ok: true, slug })
      } catch (err) {
        console.error('admin release create failed', err)
        return res.status(500).json({ error: 'Unable to create release' })
      }
    }

    // multipart/form-data: albumName, releaseType, releaseDate, notes, hidden, tracks[], cover
    let albumName = ''
    let releaseType = 'album'
    let releaseDate = ''
    let notes = ''
    let hidden = false
    const trackFiles: Array<{ filename: string; path: string }> = []
    const trackNames: string[] = []
    let coverFile: { filename: string; path: string } | null = null

    try {
      await new Promise<void>((resolve, reject) => {
        const bb = busboy({ headers: req.headers, limits: { fileSize: 2 * 1024 * 1024 * 1024 } }) // 2GB per file
        const pending: Promise<void>[] = []
        bb.on('field', (name: string, val: string) => {
          if (name === 'albumName') albumName = val.trim()
          else if (name === 'releaseType') releaseType = val.trim()
          else if (name === 'releaseDate') releaseDate = val.trim()
          else if (name === 'notes') notes = val
          else if (name === 'hidden') hidden = val === 'true'
          else if (name === 'trackNames') trackNames.push(val)
        })
        bb.on('file', (field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          if (field === 'cover') {
            const ext = path.extname(info.filename).toLowerCase()
            if (!COVER_EXTS.has(ext) && !IMAGE_CONVERT_EXTS.has(ext)) { stream.resume(); return }
            const tmpPath = path.join(TMP_DIR, `cover-${Date.now()}${ext}`)
            const ws = createWriteStream(tmpPath)
            stream.pipe(ws)
            pending.push(new Promise<void>((r, j) => { ws.on('finish', () => { coverFile = { filename: info.filename, path: tmpPath }; r() }); ws.on('error', j); stream.on('error', j) }))
          } else if (field === 'tracks') {
            const ext = path.extname(info.filename).toLowerCase()
            if (!AUDIO_EXTS.has(ext)) { stream.resume(); return }
            const tmpPath = path.join(TMP_DIR, `track-${Date.now()}-${path.basename(info.filename)}`)
            const ws = createWriteStream(tmpPath)
            stream.pipe(ws)
            pending.push(new Promise<void>((r, j) => { ws.on('finish', () => { trackFiles.push({ filename: info.filename, path: tmpPath }); r() }); ws.on('error', j); stream.on('error', j) }))
          } else {
            stream.resume()
          }
        })
        bb.on('error', reject)
        bb.on('finish', () => Promise.all(pending).then(() => resolve()).catch(reject))
        req.pipe(bb)
      })

      if (!albumName) return res.status(400).json({ error: 'albumName is required' })
      const slug = slugify(albumName)
      const dirName = releaseDirName(albumName)
      if (!slug || !dirName) return res.status(400).json({ error: 'Invalid album name' })
      const newDir = path.join(MUSIC_ROOT, dirName)
      try {
        await access(newDir)
        // A failed upload can leave an empty release shell behind. Let the
        // user retry instead of blocking them with a permanent 409.
        if (await releaseHasContent(newDir)) {
          return res.status(409).json({ error: 'Release with this name already exists' })
        }
      } catch { /* ok */ }

      if (!RELEASE_TYPES.includes(releaseType)) releaseType = 'album'

      await mkdir(path.join(newDir, 'tracks', 'source'), { recursive: true })
      await mkdir(path.join(newDir, 'tracks', 'stream'), { recursive: true })
      await mkdir(path.join(newDir, 'tracks', 'preview'), { recursive: true })
      await mkdir(path.join(newDir, 'cover'), { recursive: true })
      await mkdir(path.join(newDir, 'playlists'), { recursive: true })
        await mkdir(path.join(newDir, 'notes'), { recursive: true })
        await writeFile(path.join(newDir, ALBUM_NAME_FILE), albumName, 'utf-8')
      if (notes) await writeFile(path.join(newDir, 'notes', 'notes'), notes, 'utf-8')
      if (releaseDate) await writeFile(path.join(newDir, '.release-date'), releaseDate, 'utf-8')
      if (releaseType !== 'album') await writeFile(path.join(newDir, '.release-type'), releaseType, 'utf-8')
      if (hidden) await writeFile(path.join(newDir, '.release-hidden'), 'true', 'utf-8')

      // Move uploaded tracks to source dir
      const sourceDir = path.join(newDir, 'tracks', 'source')
      const streamDir = path.join(newDir, 'tracks', 'stream')
      console.log('Processing tracks:', trackFiles.length, 'files')
      for (let i = 0; i < trackFiles.length; i++) {
        const track = trackFiles[i]
        const customName = trackNames[i]
        const ext = path.extname(track.filename)
        const finalName = customName ? `${customName}${ext}` : track.filename
        const dest = path.join(sourceDir, finalName)
        console.log(`Moving track ${i}: ${track.path} -> ${dest}`)
        await rename(track.path, dest)
        // Generate HLS in background
        const trackStreamDir = path.join(streamDir, path.basename(finalName, ext))
        await mkdir(trackStreamDir, { recursive: true })
        convertAudioToHls(dest, trackStreamDir, finalName)
          .then(() => spawnRebuildFor())
          .catch((e) => console.error('HLS gen failed for', finalName, e))
      }

      // Process cover
      if (coverFile) {
        const cover = coverFile as { filename: string; path: string }
        const coverDir = path.join(newDir, 'cover')
        const coverExt = path.extname(cover.filename).toLowerCase()
        const coverDest = path.join(coverDir, `cover${coverExt}`)
        await rename(cover.path, coverDest)
        await processCoverImage(coverDest, coverDir).catch((e) => console.error('Cover processing failed', e))
      }

      spawnRebuildFor()
      writeReleaseMdx(slug, newDir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
      return res.status(200).json({ ok: true, slug })
    } catch (err) {
      console.error('admin release create failed', err)
      // Cleanup tmp files
      for (const track of trackFiles) {
        await rm(track.path, { force: true }).catch(() => {})
      }
      if (coverFile) {
        const cover = coverFile as { filename: string; path: string }
        await rm(cover.path, { force: true }).catch(() => {})
      }
      return res.status(500).json({ error: 'Unable to create release' })
    }
  })

  router.post('/:slug/cover', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })

    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) return res.status(400).json({ error: 'Expected multipart/form-data' })

    const coverDir = path.join(album.dir, 'cover')
    await mkdir(coverDir, { recursive: true })

    let savedFile = ''
    try {
      await new Promise<void>((resolve, reject) => {
        const bb = busboy({ headers: req.headers, limits: { files: 1 } })
        bb.on('file', (_field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          const ext = path.extname(info.filename).toLowerCase()
          if (!COVER_EXTS.has(ext)) { stream.resume(); return }
          const filename = `cover${ext}`
          const dest = path.join(coverDir, filename)
          savedFile = filename
          const ws = createWriteStream(dest)
          stream.pipe(ws)
          new Promise<void>((r, j) => { ws.on('finish', r); ws.on('error', j); stream.on('error', j) })
        })
        bb.on('error', reject)
        bb.on('finish', resolve)
        req.pipe(bb)
      })

      if (!savedFile) return res.status(400).json({ error: 'No valid image file received' })

      const srcPath = path.join(coverDir, savedFile)
      const { webp, preview } = await processCoverImage(srcPath, coverDir)

      // remove old cover files
      const coverFiles = await readdir(coverDir).catch(() => [])
      for (const f of coverFiles) {
        if (f !== webp && f !== preview && !f.startsWith('cover')) continue
        if (f === webp || f === preview) continue
        await rm(path.join(coverDir, f), { force: true }).catch(() => {})
      }

      releaseService.invalidateCache(slug)
      spawnRebuildFor()
      writeReleaseMdx(slug, album.dir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
      return res.json({ ok: true, coverUrl: `/media/${mediaRelDir}/${album.name}/cover/${webp}`, coverPreviewUrl: `/media/${mediaRelDir}/${album.name}/cover/${preview}` })
    } catch (err) {
      console.error('admin release cover upload failed', err)
      return res.status(500).json({ error: 'Unable to upload cover' })
    }
  })

  router.delete('/:slug/cover', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })

    const coverDir = path.join(album.dir, 'cover')
    try {
      const files = await readdir(coverDir).catch(() => [])
      for (const f of files) {
        await rm(path.join(coverDir, f), { force: true }).catch(() => {})
      }
      releaseService.invalidateCache(slug)
      spawnRebuildFor()
      writeReleaseMdx(slug, album.dir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin release cover delete failed', err)
      return res.status(500).json({ error: 'Unable to delete cover' })
    }
  })

  router.post('/:slug/tracks', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })

    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) return res.status(400).json({ error: 'Expected multipart/form-data' })

    const tracksDir = path.join(album.dir, 'tracks')
    const sourceDir = path.join(tracksDir, 'source')
    const streamDir = path.join(tracksDir, 'stream')
    const previewDir = path.join(tracksDir, 'preview')
    await mkdir(sourceDir, { recursive: true })
    await mkdir(streamDir, { recursive: true })
    await mkdir(previewDir, { recursive: true })

    let nextOrder = 0
    const saved: string[] = []
    try {
      await new Promise<void>((resolve, reject) => {
        const bb = busboy({ headers: req.headers, limits: { fileSize: 2 * 1024 * 1024 * 1024 } }) // 2GB per file
        const pending: Promise<void>[] = []
        bb.on('field', (name: string, val: string) => {
          if (name === 'order') nextOrder = Math.max(nextOrder, parseInt(val, 10) + 1)
        })
        bb.on('file', (field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          const ext = path.extname(info.filename).toLowerCase()
          if (!AUDIO_EXTS.has(ext)) { stream.resume(); return }
          const rawBase = path.basename(info.filename, ext)
          const base = field === 'tracks' ? (stripOrderPrefixes(rawBase) || rawBase) : rawBase
          // Add order prefix only for bulk track uploads (field='tracks'), not for replace (field='file')
          const safeName = field === 'tracks' ? `${String(nextOrder).padStart(3, '0')}__${base}${ext}` : `${base}${ext}`
          if (field === 'tracks') nextOrder++
          const dest = path.join(sourceDir, safeName)
          saved.push(safeName)
          const ws = createWriteStream(dest)
          stream.pipe(ws)
          pending.push(new Promise<void>((r, j) => { ws.on('finish', r); ws.on('error', j); stream.on('error', j) }))
        })
        bb.on('error', reject)
        bb.on('finish', () => Promise.all(pending).then(() => resolve()).catch(reject))
        req.pipe(bb)
      })

      if (!saved.length) return res.status(400).json({ error: 'No valid audio files received' })

      // Generate HLS stream for each track in background
      for (const filename of saved) {
        const srcPath = path.join(sourceDir, path.basename(filename))
        const trackStreamDir = path.join(streamDir, path.basename(filename, path.extname(filename)))
        await mkdir(trackStreamDir, { recursive: true })
        convertAudioToHls(srcPath, trackStreamDir, filename)
          .then(() => spawnRebuildFor())
          .catch((e) => console.error('HLS gen failed for', filename, e))
      }

      releaseService.invalidateCache(slug)
      spawnRebuildFor()
      writeReleaseMdx(slug, album.dir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
      return res.json({ ok: true, files: saved })
    } catch (err) {
      console.error('admin release tracks upload failed', err)
      return res.status(500).json({ error: 'Unable to upload tracks' })
    }
  })

  router.post('/:slug/tracks/reorder', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })

    const order = Array.isArray(req.body?.order) ? req.body.order as string[] : []
    if (order.length === 0) return res.status(400).json({ error: 'Order array required' })

    const tracksDir = path.join(album.dir, 'tracks')
    const sourceDir = path.join(tracksDir, 'source')
    const streamDir = path.join(tracksDir, 'stream')
    const previewDir = path.join(tracksDir, 'preview')
    const reorderSuffix = '.reorder-tmp'

    try {
      const files = (await readdir(sourceDir).catch(() => [] as string[])).filter((f) => TRACK_FILE_RE.test(f))

      // First, clean up any leftover .reorder-tmp files from previous aborted reorders
      for (const f of await readdir(sourceDir).catch(() => [] as string[])) {
        if (f.endsWith(reorderSuffix)) {
          const clean = f.slice(0, -reorderSuffix.length)
          await rename(path.join(sourceDir, f), path.join(sourceDir, clean)).catch(() => {})
        }
      }

      const plan: Array<{ oldName: string; newName: string; oldStem: string; newStem: string }> = []
      const used = new Set<string>()

      for (let i = 0; i < order.length; i++) {
        const raw = order[i]
        if (!raw || raw.includes('..')) continue
        // Strip any directory prefix (e.g. "source/") for matching
        const requested = raw.replace(/^.*[/\\]/, '')
        // Match by exact name first, then by canonical key so files that still
        // carry accumulated numeric prefixes can be found and cleaned up.
        const requestedKey = canonicalTrackKey(requested)
        const sourceFile = files.find((f) => !used.has(f) && f === requested)
          ?? files.find((f) => !used.has(f) && canonicalTrackKey(f) === requestedKey)
        if (!sourceFile) continue
        used.add(sourceFile)

        const ext = path.extname(sourceFile)
        const cleanBase = stripOrderPrefixes(path.basename(sourceFile, ext)) || path.basename(sourceFile, ext)
        const newName = `${String(i + 1).padStart(3, '0')}__${cleanBase}${ext}`
        plan.push({
          oldName: sourceFile,
          newName,
          oldStem: path.basename(sourceFile, ext),
          newStem: path.basename(newName, ext),
        })
      }

      // Rename source files through a temp suffix so swaps can't collide.
      for (const item of plan) {
        await rename(path.join(sourceDir, item.oldName), path.join(sourceDir, `${item.newName}${reorderSuffix}`))
      }
      for (const item of plan) {
        await rename(path.join(sourceDir, `${item.newName}${reorderSuffix}`), path.join(sourceDir, item.newName))
      }

      // Keep the HLS and preview assets paired with their renamed source files.
      const streamEntries = (await readdir(streamDir).catch(() => [] as string[]))
      const previewEntries = (await readdir(previewDir).catch(() => [] as string[]))
      for (const item of plan) {
        if (item.oldStem === item.newStem) continue

        const oldStream = streamEntries.find((entry) => entry === item.oldStem)
          ?? streamEntries.find((entry) => canonicalTrackKey(entry) === canonicalTrackKey(item.oldStem))
        if (oldStream) {
          await rename(path.join(streamDir, oldStream), path.join(streamDir, `${item.newStem}${reorderSuffix}`)).catch(() => {})
        }

        const oldPreview = previewEntries.find((entry) => path.basename(entry, path.extname(entry)) === item.oldStem)
          ?? previewEntries.find((entry) => canonicalTrackKey(entry) === canonicalTrackKey(item.oldStem))
        if (oldPreview) {
          const previewExt = path.extname(oldPreview)
          await rename(path.join(previewDir, oldPreview), path.join(previewDir, `${item.newStem}${previewExt}${reorderSuffix}`)).catch(() => {})
        }
      }
      for (const entry of await readdir(streamDir).catch(() => [] as string[])) {
        if (!entry.endsWith(reorderSuffix)) continue
        const target = entry.slice(0, -reorderSuffix.length)
        await rm(path.join(streamDir, target), { recursive: true, force: true }).catch(() => {})
        await rename(path.join(streamDir, entry), path.join(streamDir, target)).catch(() => {})
      }
      for (const entry of await readdir(previewDir).catch(() => [] as string[])) {
        if (!entry.endsWith(reorderSuffix)) continue
        const target = entry.slice(0, -reorderSuffix.length)
        await rm(path.join(previewDir, target), { force: true }).catch(() => {})
        await rename(path.join(previewDir, entry), path.join(previewDir, target)).catch(() => {})
      }

      // Remap per-track metadata keys so preview/main flags survive a reorder.
      if (plan.length > 0) {
        const metaPath = path.join(album.dir, '.track-meta.json')
        const meta = await readJsonObject(metaPath)
        if (meta) {
          const container = meta.tracks && typeof meta.tracks === 'object' ? meta.tracks as Record<string, unknown> : meta
          const next: Record<string, unknown> = { ...container }
          for (const item of plan) {
            if (item.oldName === item.newName) continue
            if (item.oldName in next) {
              next[item.newName] = next[item.oldName]
              delete next[item.oldName]
            }
            if (`source/${item.oldName}` in next) {
              next[`source/${item.newName}`] = next[`source/${item.oldName}`]
              delete next[`source/${item.oldName}`]
            }
          }
          const payload = meta.tracks && typeof meta.tracks === 'object' ? { ...meta, tracks: next } : next
          await writeFile(metaPath, JSON.stringify(payload, null, 2), 'utf-8').catch(() => {})
        }
      }

      releaseService.invalidateCache(slug)
      spawnRebuildFor()
      return res.json({ ok: true, message: 'Track order saved' })
    } catch (err) {
      console.error('admin release tracks reorder failed', err)
      return res.status(500).json({ error: 'Unable to reorder tracks' })
    }
  })

  router.patch('/:slug', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })

    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })

    const albumDir = album.dir
    const newAlbumName = typeof req.body?.albumName === 'string' ? req.body.albumName.trim() || null : null
    const newNotes = typeof req.body?.notes === 'string' ? req.body.notes : null
    const newReleaseType = typeof req.body?.releaseType === 'string' ? req.body.releaseType : null
    const newReleaseDate = typeof req.body?.releaseDate === 'string' ? req.body.releaseDate.trim() : null
    const newHidden = req.body?.hidden !== undefined ? Boolean(req.body.hidden) : null
    const trackRenames = req.body?.trackRenames && typeof req.body.trackRenames === 'object' ? req.body.trackRenames as Record<string, string> : null
    const trackDeletes = Array.isArray(req.body?.trackDeletes) ? req.body.trackDeletes as string[] : null
    const newLinks = req.body?.links && typeof req.body.links === 'object' ? req.body.links as Record<string, string | null> : null
    const newGenres = req.body?.genres && typeof req.body.genres === 'object' ? req.body.genres as { main?: string[]; sub?: string[] } : null
    const newTrackMeta = req.body?.trackMeta && typeof req.body.trackMeta === 'object' ? req.body.trackMeta as Record<string, { previewable?: boolean; isMain?: boolean }> : null

    try {
      if (newNotes !== null) {
        const notesDir = path.join(albumDir, 'notes')
        await mkdir(notesDir, { recursive: true })
        await writeFile(path.join(notesDir, 'notes'), newNotes, 'utf-8')
      }

      if (newReleaseType !== null) {
        // release type is stored in the manifest after rebuild; for now we write it as a marker file
        const typeFile = path.join(albumDir, '.release-type')
        await writeFile(typeFile, newReleaseType, 'utf-8')
      }

      if (newReleaseDate !== null) {
        const dateFile = path.join(albumDir, '.release-date')
        if (newReleaseDate) await writeFile(dateFile, newReleaseDate, 'utf-8')
        else await rm(dateFile, { force: true }).catch(() => {})
      }

      if (newGenres !== null) {
        const normalized = {
          main: Array.isArray(newGenres.main) ? newGenres.main.map(String).filter(Boolean) : [],
          sub: Array.isArray(newGenres.sub) ? newGenres.sub.map(String).filter(Boolean) : [],
        }
        await writeFile(path.join(albumDir, '.genre'), JSON.stringify(normalized), 'utf-8')
      }

      if (newTrackMeta !== null) {
        await writeFile(path.join(albumDir, '.track-meta.json'), JSON.stringify({ tracks: newTrackMeta }, null, 2), 'utf-8')
      }

      if (newHidden !== null) {
        const hiddenFile = path.join(albumDir, '.release-hidden')
        if (newHidden) await writeFile(hiddenFile, 'true', 'utf-8')
        else await rm(hiddenFile, { force: true }).catch(() => {})
      }

      if (newLinks !== null) {
        const linksFile = path.join(albumDir, '.links')
        const existing: Record<string, string | null> = { spotify: null, yandexMusic: null, bandcamp: null, soundcloud: null }
        try { const l = await readFile(linksFile, 'utf-8'); const parsed = JSON.parse(l); if (parsed && typeof parsed === 'object') Object.assign(existing, parsed) } catch {}
        await writeFile(linksFile, JSON.stringify({ ...existing, ...newLinks }), 'utf-8')
      }

      if (Array.isArray(trackDeletes)) {
        const tracksDir = path.join(albumDir, 'tracks')
        for (const filename of trackDeletes) {
          if (typeof filename !== 'string' || filename.includes('..')) continue
          const ext = path.extname(filename)
          const stem = path.basename(filename, ext)
          const key = canonicalTrackKey(filename)
          await rm(path.join(tracksDir, 'source', filename), { force: true }).catch(() => {})
          for (const entry of await readdir(path.join(tracksDir, 'stream')).catch(() => [] as string[])) {
            if (entry === stem || canonicalTrackKey(entry) === key) {
              await rm(path.join(tracksDir, 'stream', entry), { recursive: true, force: true }).catch(() => {})
            }
          }
          for (const entry of await readdir(path.join(tracksDir, 'preview')).catch(() => [] as string[])) {
            if (path.basename(entry, path.extname(entry)) === stem || canonicalTrackKey(entry) === key) {
              await rm(path.join(tracksDir, 'preview', entry), { force: true }).catch(() => {})
            }
          }
        }
      }

      if (trackRenames) {
        const tracksDir = path.join(albumDir, 'tracks')
        for (const [oldName, newName] of Object.entries(trackRenames)) {
          if (oldName.includes('..') || newName.includes('..')) continue
          const oldExt = path.extname(oldName)
          const newExt = path.extname(newName) || oldExt
          const oldStem = path.basename(oldName, oldExt)
          const newStem = path.basename(newName, newExt)
          const key = canonicalTrackKey(oldName)
          await rename(path.join(tracksDir, 'source', oldName), path.join(tracksDir, 'source', newName)).catch(() => {})
          for (const entry of await readdir(path.join(tracksDir, 'stream')).catch(() => [] as string[])) {
            if (entry === oldStem || canonicalTrackKey(entry) === key) {
              await rm(path.join(tracksDir, 'stream', newStem), { recursive: true, force: true }).catch(() => {})
              await rename(path.join(tracksDir, 'stream', entry), path.join(tracksDir, 'stream', newStem)).catch(() => {})
              break
            }
          }
          for (const entry of await readdir(path.join(tracksDir, 'preview')).catch(() => [] as string[])) {
            const entryStem = path.basename(entry, path.extname(entry))
            if (entryStem === oldStem || canonicalTrackKey(entry) === key) {
              const target = `${newStem}${path.extname(entry)}`
              await rm(path.join(tracksDir, 'preview', target), { force: true }).catch(() => {})
              await rename(path.join(tracksDir, 'preview', entry), path.join(tracksDir, 'preview', target)).catch(() => {})
              break
            }
          }
        }
      }

      let finalDir = albumDir
      if (newAlbumName !== null) {
        const nextDirName = releaseDirName(newAlbumName)
        if (!nextDirName) return res.status(400).json({ error: 'Invalid album name' })
        if (nextDirName !== album.name) {
          const newDir = path.join(MUSIC_ROOT, nextDirName)
          try {
            await access(newDir)
            return res.status(409).json({ error: 'Release with this name already exists' })
          } catch { /* ok */ }
          await rename(albumDir, newDir)
          finalDir = newDir
          // The MDX files are keyed by slug; drop the old ones after a rename.
          const newSlug = slugify(nextDirName)
          if (newSlug !== slug) {
            await rm(path.join(MDX_DIR('en'), `${path.basename(slug)}.mdx`), { force: true }).catch(() => {})
          }
        }
        await writeFile(path.join(finalDir, ALBUM_NAME_FILE), newAlbumName, 'utf-8')
      }

      releaseService.invalidateCache(slug)
      if (newAlbumName && slugify(newAlbumName) !== slug) releaseService.invalidateCache(slugify(newAlbumName))
      spawnRebuildFor()
      writeReleaseMdx(slugify(path.basename(finalDir)), finalDir, mdxOpts).catch((e) => console.error('writeReleaseMdx failed', e))
      return res.status(200).json({ ok: true, slug: slugify(path.basename(finalDir)) })
    } catch (err) {
      console.error('admin release patch failed', err)
      return res.status(500).json({ error: 'Unable to update release' })
    }
  })

  // ── Regenerate all caches ──
  router.post('/regenerate-all', enforceSameOrigin, guard, async (req, res) => {
    try {
      const jobId = await releaseService.startRegenerateAllJob()
      return res.status(200).json({ ok: true, jobId })
    } catch (err) {
      console.error('admin regenerate-all failed', err)
      return res.status(500).json({ error: 'Unable to start regeneration' })
    }
  })

  // ── Regenerate manifest ──
  router.post('/regenerate-manifest', enforceSameOrigin, guard, async (req, res) => {
    try {
      const jobId = await releaseService.startRegenerateManifestJob()
      return res.status(200).json({ ok: true, jobId })
    } catch (err) {
      console.error('admin regenerate-manifest failed', err)
      return res.status(500).json({ error: 'Unable to regenerate manifest' })
    }
  })

  router.delete('/:slug', enforceSameOrigin, guard, async (req, res) => {
    const slug = typeof req.params.slug === 'string' ? path.basename(req.params.slug.trim()) : ''
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const album = await getAlbumDir(root, slug)
    if (!album) return res.status(404).json({ error: 'Release not found' })
    try {
      releaseService.removeRelease(slug)
      await rm(album.dir, { recursive: true, force: true })
      await rm(path.join(MDX_DIR('en'), `${path.basename(slug)}.mdx`), { force: true })
      // Drop it from the live manifest right away instead of waiting for the
      // debounced rebuild; a stale entry made deletes look like no-ops.
      await removeReleaseFromManifest(manifestPath, slug)
      spawnRebuildFor()
      return res.status(200).json({ ok: true })
    } catch (err) {
      console.error('admin release delete failed', err)
      return res.status(500).json({ error: 'Unable to delete release' })
    }
  })

  // Startup cleanup: recover _tmp_ files left from previous failed reorders
  cleanupTempFiles(MUSIC_ROOT).catch(() => {})

  return router
}

async function cleanupTempFiles(root: string) {
  try {
    const dirs = await readdir(root, { withFileTypes: true })
    for (const d of dirs) {
      if (!d.isDirectory()) continue
      const sourceDir = path.join(root, d.name, 'tracks', 'source')
      try {
        const files = await readdir(sourceDir)
        let changed = false
        for (const f of files) {
          if (f.endsWith('.reorder-tmp')) {
            const clean = f.slice(0, -13)
            await rename(path.join(sourceDir, f), path.join(sourceDir, clean)).catch(() => {})
            changed = true
          }
          // Recover files with _tmp_ prefix from old race condition bugs
          const oldTmp = f.match(/^_+tmp_\d+_+(.+)$/)
          if (oldTmp && oldTmp[1]) {
            const cleanName = oldTmp[1]
            await rename(path.join(sourceDir, f), path.join(sourceDir, cleanName)).catch(() => {})
            changed = true
          }
        }
        if (changed) console.log(`[admin] cleaned up temp files in ${d.name}/tracks/source/`)
      } catch { /* no source dir, skip */ }
    }
  } catch { /* no music root */ }
}
