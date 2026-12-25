import { readdir, readFile, stat, writeFile, access, mkdir, rename } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import path from 'node:path'

type Track = {
  index: number
  title: string
  artist?: string | null
  album?: string | null
  url: string
  streamUrl: string | null
  sourceUrl: string | null
  previewUrl: string | null
  duration: number | null
  sourceSampleRate: number | null
  sourceBitDepth: number | null
  links: { bandcamp: string | null; soundcloud: string | null }
  previewable?: boolean
  isMain?: boolean
}

type Release = {
  slug: string
  albumName: string
  sourceDirName: string
  artist: string
  artistSlug: string
  coverUrl: string
  coverPreviewUrl: string | null
  releaseDate: string
  releaseType?: string | null
  notes: string
  genre: { en: string; ru: string }
  genres: { main: string[]; sub: string[] }
  playlistM3uUrl: string | null
  playlistM3u8Url: string | null
  previewPlaylistM3uUrl: string | null
  previewPlaylistM3u8Url: string | null
  tracks: Track[]
  links: { bandcamp: string | null; soundcloud: string | null }
  hidden?: boolean
}

const ROOT = process.cwd()
const GENERATED_DIR = path.join(ROOT, 'src', 'generated')
const COLLECTIONS = [
  { label: 'music', root: path.join(ROOT, 'public', 'media', 'music'), out: path.join(GENERATED_DIR, 'release-manifest.json') },
  { label: 'analogue', root: path.join(ROOT, 'public', 'media', 'analogue'), out: path.join(GENERATED_DIR, 'analogue-manifest.json') },
  { label: 'exethyl', root: path.join(ROOT, 'public', 'media', 'exethyl'), out: path.join(GENERATED_DIR, 'exethyl-manifest.json') },
  { label: 'unreleases', root: path.join(ROOT, 'public', 'media', 'unreleases'), out: path.join(GENERATED_DIR, 'unreleases-manifest.json') },
] as const

const TRACK_EXT_RE = /\.(wav|mp3|flac|ogg|opus|m4a|aac)$/i
const COVER_EXT_RE = /\.(jpg|jpeg|png|webp|avif)$/i

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, (m) => ` ${m.slice(1, -1)} `)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/--+/g, '-')
}
function normalizeTrackTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '').trim()
  // Strip numeric ordering prefixes used for ordering (e.g., "01__My Song" -> "My Song",
  // "1__1__introid" -> "introid", "1__000__bware" -> "bware")
  let title = withoutExt.replace(/^(\d+__)+/, '')
  // Strip trailing "number - " prefix left by some naming conventions
  // (e.g., "1 - an end is always the beginning" -> "an end is always the beginning")
  title = title.replace(/^\d+\s*-\s*/, '')
  return title
}
function toPublicUrl(absPath: string): string {
  return `/${path.relative(path.join(ROOT, 'public'), absPath).split(path.sep).join('/')}`
}

// A track's HLS/preview asset directory may be named after the raw source stem
// ("000__39 tone low"), a slugified stem ("1-fallen-kingdom"), a slug with the
// numeric ordering prefix stripped ("winter-walk"), or a stem that accumulated
// repeated ordering prefixes after old reorders ("1__1__001__1 - core"). Build
// a set of equivalent keys so we can pair the lossless source file with its
// assets by identity instead of position.
function trackKeyCandidates(name: string): string[] {
  const withoutExt = name.replace(/\.[^.]+$/, '').trim()
  const out: string[] = []
  const add = (value: string) => {
    const key = slugify(value)
    if (key && !out.includes(key)) out.push(key)
  }
  add(withoutExt)
  let stripped = withoutExt
  for (let i = 0; i < 6; i++) {
    const next = stripped.replace(/^(\d+__)+/, '')
    if (next === stripped) break
    stripped = next
    add(stripped)
  }
  add(stripped.replace(/^\d+\s*[-_.]\s*/, ''))
  add(stripped.replace(/^\d+\s+/, ''))
  add(normalizeTrackTitle(name))
  return out
}
function keysOverlap(a: string[], b: string[]): boolean {
  return a.some((key) => b.includes(key))
}
function urlAssetStem(url: string, subdir: string): string | null {
  const escaped = subdir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // .../stream/<slug>/index.m3u8  or  .../preview/<stem>.ogg
  const inner = new RegExp(`/${escaped}/([^/]+?)/[^/]+?\\.m3u8$`).exec(url)
  if (inner) return decodeURIComponent(inner[1])
  const file = new RegExp(`/${escaped}/([^/]+)\\.\\w+$`).exec(url)
  return file ? decodeURIComponent(file[1]) : null
}
function matchPlaylistEntry(
  entries: Array<{ title: string; url: string }>,
  fileName: string,
): { title: string; url: string } | null {
  const candidates = trackKeyCandidates(fileName)
  for (const entry of entries) {
    const stem = urlAssetStem(entry.url, 'stream') ?? urlAssetStem(entry.url, 'preview')
    if (stem && keysOverlap(candidates, trackKeyCandidates(stem))) return entry
  }
  for (const entry of entries) {
    if (entry.title && keysOverlap(candidates, trackKeyCandidates(entry.title))) return entry
  }
  return null
}
function matchAssetEntry(entries: string[], fileName: string): string | null {
  const candidates = trackKeyCandidates(fileName)
  for (const entry of entries) {
    if (keysOverlap(candidates, trackKeyCandidates(entry))) return entry
  }
  return null
}

function parseDateFromNotes(notes: string): string | null {
  const m = notes.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/)
  if (!m) return null
  let year = m[3]
  if (year.length === 2) year = '20' + year
  return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${year}`
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

const FFMPEG_CONCURRENCY = 4
let ffmpegActive = 0
const ffmpegQueue: Array<() => void> = []

function acquireFfmpegSlot(): Promise<void> {
  if (ffmpegActive < FFMPEG_CONCURRENCY) {
    ffmpegActive++
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    ffmpegQueue.push(() => {
      ffmpegActive++
      resolve()
    })
  })
}

function releaseFfmpegSlot() {
  ffmpegActive--
  if (ffmpegQueue.length > 0) {
    const next = ffmpegQueue.shift()!
    next()
  }
}

async function probeSourceInfo(
  filePath: string,
): Promise<{ sampleRate: number | null; bitDepth: number | null; duration: number | null }> {
  await acquireFfmpegSlot()
  try {
    const out = await new Promise<string>((resolve, reject) => {
      const ff = spawn('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'a:0',
        '-show_entries',
        'stream=sample_rate,bits_per_raw_sample:stream=duration:format=duration',
        '-of',
        'default=noprint_wrappers=1',
        filePath,
      ])
      let data = ''
      let err = ''
      ff.stdout.on('data', (c: Buffer) => {
        data += c.toString()
      })
      ff.stderr.on('data', (c: Buffer) => {
        err += c.toString()
      })
      ff.on('error', reject)
      ff.on('close', (code) => {
        if (code === 0) resolve(data)
        else reject(new Error(err || `ffprobe exit ${code}`))
      })
    })
    const srMatch = out.match(/^sample_rate=(\d+)/m)
    const bdMatch = out.match(/^bits_per_raw_sample=(\d+)/m)
    // Prefer format duration (last occurrence) – stream duration for VBR mp3 can be wildly inaccurate
    const allDur = [...out.matchAll(/^duration=([\d.]+)/gm)]
    const durStr = allDur.length ? allDur[allDur.length - 1][1] : null
    return {
      sampleRate: srMatch ? parseInt(srMatch[1], 10) : null,
      bitDepth: bdMatch ? parseInt(bdMatch[1], 10) : null,
      duration: durStr ? parseFloat(durStr) : null,
    }
  } catch (err) {
    console.warn(
      `[generate-releases] ffprobe failed for ${path.basename(filePath)}: ${err instanceof Error ? err.message : err}`,
    )
    console.warn('[generate-releases] track duration/sample rate will be null — is ffmpeg installed and on PATH?')
    return { sampleRate: null, bitDepth: null, duration: null }
  } finally {
    releaseFfmpegSlot()
  }
}

async function readPlaylistTracks(filePath: string): Promise<Array<{ title: string; url: string }>> {
  if (!(await exists(filePath))) return []
  const src = await readFile(filePath, 'utf8')
  const lines = src.split(/\r?\n/)
  const out: Array<{ title: string; url: string }> = []
  let title = ''
  for (const lineRaw of lines) {
    const line = lineRaw.trim()
    if (!line) continue
    if (line.startsWith('#EXTINF:')) {
      const idx = line.indexOf(',')
      title = idx >= 0 ? line.slice(idx + 1).trim() : ''
      continue
    }
    if (line.startsWith('#')) continue
    const resolved = line.startsWith('/') ? line : toPublicUrl(path.resolve(path.dirname(filePath), line))
    out.push({ title, url: resolved })
    title = ''
  }
  return out
}

async function findTrackFiles(tracksDir: string): Promise<string[]> {
  const TRACK_EXT_RE = /\.(wav|mp3|flac|ogg|opus|m4a|aac)$/i

  // First try source directory
  const sourceDir = path.join(tracksDir, 'source')
  try {
    const sourceFiles = (await readdir(sourceDir)).filter((f) => TRACK_EXT_RE.test(f))
    if (sourceFiles.length > 0) {
      return sourceFiles.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    }
  } catch {
    /* source dir doesn't exist */
  }

  // Then try wav directory
  const wavDir = path.join(tracksDir, 'wav')
  try {
    const wavFiles = (await readdir(wavDir)).filter((f) => TRACK_EXT_RE.test(f))
    if (wavFiles.length > 0) {
      return wavFiles.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    }
  } catch {
    /* wav dir doesn't exist */
  }

  // Finally try root tracks directory
  const rootFiles = (await readdir(tracksDir)).filter((f) => TRACK_EXT_RE.test(f))
  return rootFiles.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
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
  tracks?: Array<{ index?: number; title?: string; file?: string; duration?: number }>
}

// Unreleased collections are stored as a flat directory: the audio files,
// cover and meta.json live directly in the release folder instead of using
// tracks/source + cover/ like regular album folders. Build the same manifest
// shape so they render/download through the normal release UI.
async function buildFlatRelease(albumDir: string, dirName: string, meta: FlatMeta): Promise<Release> {
  const trackMeta = await readFile(path.join(albumDir, '.track-meta.json'), 'utf8')
    .then((m) => {
      const parsed = JSON.parse(m)
      return (parsed && typeof parsed === 'object'
        ? (parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : parsed)
        : {}) as Record<string, { previewable?: boolean; isMain?: boolean; title?: string; artist?: string; album?: string }>
    })
    .catch(() => ({} as Record<string, { previewable?: boolean; isMain?: boolean; title?: string; artist?: string; album?: string }>))

  const readText = async (file: string) => (await readFile(path.join(albumDir, file), 'utf8').catch(() => '')).trim()
  const albumName = (await readText('.album-name')) || String(meta.title || '').trim() || dirName
  const rawArtist = (await readText('.artist')) || String(meta.artist || '').trim()
  const artist = rawArtist || 'D7TUN6'
  const artistSlug = (await readText('.artist-slug')) || slugify(artist) || 'd7tun6'
  const rawDate = (await readText('.release-date')) || String(meta.date || '').trim()
  const notes = (await readFile(path.join(albumDir, 'notes', 'notes'), 'utf8').catch(() => '')).trim() ||
    String(meta.notes || meta.description || '').trim()
  const releaseDate = rawDate || parseDateFromNotes(notes) || (() => {
    const d = new Date()
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
  })()
  const releaseType = (await readFile(path.join(albumDir, '.release-type'), 'utf8').catch(() => '')).trim() ||
    String(meta.releaseType || 'album').trim()

  let genres: { main: string[]; sub: string[] } = { main: [], sub: [] }
  try {
    const rawGenre = await readFile(path.join(albumDir, '.genre'), 'utf8')
    const parsed = JSON.parse(rawGenre)
    if (parsed && typeof parsed === 'object') {
      genres = {
        main: Array.isArray(parsed.main) ? parsed.main.map((x: string) => String(x).trim().toLowerCase()).filter(Boolean) : [],
        sub: Array.isArray(parsed.sub) ? parsed.sub.map((x: string) => String(x).trim().toLowerCase()).filter(Boolean) : [],
      }
    }
  } catch {}
  if (genres.main.length === 0 && genres.sub.length === 0 && meta.genres) {
    genres = {
      main: Array.isArray(meta.genres.main) ? meta.genres.main.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
      sub: Array.isArray(meta.genres.sub) ? meta.genres.sub.map((x) => String(x).trim().toLowerCase()).filter(Boolean) : [],
    }
  }
  if (genres.main.length === 0 && genres.sub.length === 0 && meta.genre) {
    if (typeof meta.genre === 'string') {
      const g = meta.genre.trim().toLowerCase()
      if (g) genres.main = [g]
    } else {
      const g = String(meta.genre.en || meta.genre.ru || '').trim().toLowerCase()
      if (g) genres.main = [g]
    }
  }

  const listed = Array.isArray(meta.tracks) ? meta.tracks : []
  const entries = listed
    .filter((entry): entry is { file: string; index?: number; title?: string; duration?: number } =>
      Boolean(entry && typeof entry.file === 'string' && TRACK_EXT_RE.test(entry.file)),
    )
    .slice()
    .sort((a, b) => {
      const ai = Number(a.index)
      const bi = Number(b.index)
      if (Number.isFinite(ai) && Number.isFinite(bi) && ai !== bi) return ai - bi
      return a.file.localeCompare(b.file, undefined, { numeric: true, sensitivity: 'base' })
    })
  if (entries.length === 0) {
    const files = (await readdir(albumDir, { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isFile() && TRACK_EXT_RE.test(entry.name))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    for (const file of files) entries.push({ file })
  }

  const tracks: Track[] = []
  let sequence = 0
  for (const entry of entries) {
    const fileName = entry.file
    const abs = path.join(albumDir, fileName)
    if (!(await exists(abs))) continue
    sequence++
    const sourceInfo = await probeSourceInfo(abs)
    const override = trackMeta[fileName] || trackMeta[`source/${fileName}`] || {}
    const numericIndex = Number(entry.index)
    const index = Number.isFinite(numericIndex) && numericIndex > 0 ? numericIndex : sequence
    const sourceUrl = toPublicUrl(abs)
    tracks.push({
      index,
      title: override.title || (typeof entry.title === 'string' && entry.title.trim()) || normalizeTrackTitle(fileName),
      artist: override.artist || null,
      album: override.album || null,
      url: sourceUrl,
      streamUrl: null,
      sourceUrl,
      previewUrl: null,
      duration: sourceInfo.duration ?? (Number.isFinite(Number(entry.duration)) ? Number(entry.duration) : null),
      sourceSampleRate: sourceInfo.sampleRate,
      sourceBitDepth: sourceInfo.bitDepth,
      links: { bandcamp: null, soundcloud: null },
      previewable: override.previewable !== false,
      isMain: override.isMain === true,
    })
  }

  const coverName = String(meta.cover || '').trim()
  const coverAbs = coverName && (await exists(path.join(albumDir, coverName))) ? path.join(albumDir, coverName) : null
  const coverFallbackAbs = coverAbs ?? path.join(ROOT, 'public', 'media', 'background', 'bg.jpg')
  const coverPreviewCandidates = [
    path.join(albumDir, 'cover', 'cover-preview.webp'),
    path.join(albumDir, 'cover-preview.webp'),
    ...(coverName
      ? [path.join(albumDir, `${path.basename(coverName, path.extname(coverName))}-preview.webp`)]
      : []),
  ]
  let coverPreviewAbs: string | null = null
  for (const candidate of coverPreviewCandidates) {
    if (await exists(candidate)) {
      coverPreviewAbs = candidate
      break
    }
  }
  const isHidden = (await readFile(path.join(albumDir, '.release-hidden'), 'utf8').catch(() => '')).trim() === 'true'
  let links: { bandcamp: string | null; soundcloud: string | null } = { bandcamp: null, soundcloud: null }
  try {
    const l = JSON.parse(await readFile(path.join(albumDir, '.links'), 'utf8'))
    if (l && typeof l === 'object') links = { ...links, ...l }
  } catch {}

  const genreEn = genres.main[0] || 'electronic'
  const genreRu = genres.main[0] || 'electronic'
  const slug = String(meta.slug || '').trim() || slugify(dirName)
  return {
    slug: slug,
    albumName,
    sourceDirName: dirName,
    artist,
    artistSlug,
    coverUrl: toPublicUrl(coverFallbackAbs),
    coverPreviewUrl: coverPreviewAbs ? toPublicUrl(coverPreviewAbs) : null,
    releaseDate,
    releaseType,
    notes,
    genre: { en: genreEn, ru: genreRu },
    genres,
    playlistM3uUrl: null,
    playlistM3u8Url: null,
    previewPlaylistM3uUrl: null,
    previewPlaylistM3u8Url: null,
    tracks,
    links,
    hidden: isHidden,
  }
}

async function buildRelease(musicRoot: string, dirName: string, _force: boolean): Promise<Release> {
  const albumDir = path.join(musicRoot, dirName)
  const flatMeta = await readFile(path.join(albumDir, 'meta.json'), 'utf8')
    .then((raw) => JSON.parse(raw) as FlatMeta)
    .catch(() => null)
  if (flatMeta && Array.isArray(flatMeta.tracks)) {
    return buildFlatRelease(albumDir, dirName, flatMeta)
  }
  const albumName =
    (await readFile(path.join(albumDir, '.album-name'), 'utf8')
      .catch(() => '')
      .then((n) => n.trim())) || dirName
  const coverDir = path.join(albumDir, 'cover')
  const tracksDir = path.join(albumDir, 'tracks')
  const notesFile = path.join(albumDir, 'notes', 'notes')
  const playlistsDir = path.join(albumDir, 'playlists')

  const sourceTracksDir = path.join(tracksDir, 'source')
  await mkdir(sourceTracksDir, { recursive: true })

  const trackFiles = await findTrackFiles(tracksDir)
  for (const fileName of trackFiles) {
    // Check if file is already in source
    const sourceFile = path.join(sourceTracksDir, fileName)
    if (await exists(sourceFile)) continue

    // Try to find and copy from wav or root (don't mutate source dirs)
    const wavDir = path.join(tracksDir, 'wav')
    const from = (await exists(path.join(wavDir, fileName)))
      ? path.join(wavDir, fileName)
      : path.join(tracksDir, fileName)
    if (await exists(from)) {
      try {
        const data = await readFile(from)
        await writeFile(sourceFile, data)
      } catch (err) {
        console.warn(`[generate-releases] failed to copy ${fileName}: ${err instanceof Error ? err.message : err}`)
      }
    }
  }

  const finalTrackFiles = (await readdir(sourceTracksDir).catch(() => []))
    .filter((f) => TRACK_EXT_RE.test(f))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  const fullPlaylist = await readPlaylistTracks(path.join(playlistsDir, 'full.m3u8'))
  const previewPlaylist = await readPlaylistTracks(path.join(playlistsDir, 'preview.m3u8'))

  const linksFile = path.join(albumDir, '.links')
  let links: { bandcamp: string | null; soundcloud: string | null } = { bandcamp: null, soundcloud: null }
  try {
    const l = await readFile(linksFile, 'utf8')
    const parsed = JSON.parse(l)
    if (parsed && typeof parsed === 'object') links = { ...links, ...parsed }
  } catch {}

  // Per-track overrides: previewable, isMain (starred track) and optional
  // metadata overrides (title/artist/album) for mixed-format collections like
  // exethyl. Keyed by source filename in <album>/.track-meta.json.
  const trackMetaFile = path.join(albumDir, '.track-meta.json')
  let trackMeta: Record<string, { previewable?: boolean; isMain?: boolean; title?: string; artist?: string; album?: string }> = {}
  try {
    const m = await readFile(trackMetaFile, 'utf8')
    const parsed = JSON.parse(m)
    if (parsed && typeof parsed === 'object') {
      trackMeta = parsed.tracks && typeof parsed.tracks === 'object' ? parsed.tracks : parsed
    }
  } catch {}

  // Discover asset directories once. Two HLS layouts exist in the archive:
  //   tracks/stream/<stem>/index.m3u8        (older fMP4 playlists)
  //   tracks/stream/<stem>/hls/index.m3u8    (current ffmpeg output)
  // Match by canonical key so accumulated numeric prefixes don't break pairing.
  const streamRoot = path.join(tracksDir, 'stream')
  const previewRoot = path.join(tracksDir, 'preview')
  const streamEntries = (await readdir(streamRoot, { withFileTypes: true }).catch(() => []))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  const previewEntries = (await readdir(previewRoot).catch(() => [] as string[]))
    .filter((entry) => TRACK_EXT_RE.test(entry))

  const tracks: Track[] = []
  const trackPromises = finalTrackFiles.map(async (fileName, i) => {
    const abs = path.join(sourceTracksDir, fileName)
    await stat(abs)
    const sourceInfo = await probeSourceInfo(abs)

    const pTrack = matchPlaylistEntry(fullPlaylist, fileName)
    const pPrev = matchPlaylistEntry(previewPlaylist, fileName)

    const streamEntry = matchAssetEntry(streamEntries, fileName)
    let streamFallback: string | null = null
    if (streamEntry) {
      const flat = path.join(streamRoot, streamEntry, 'index.m3u8')
      const nested = path.join(streamRoot, streamEntry, 'hls', 'index.m3u8')
      if (await exists(flat)) streamFallback = toPublicUrl(flat)
      else if (await exists(nested)) streamFallback = toPublicUrl(nested)
    }
    const previewEntry = matchAssetEntry(previewEntries, fileName)
    const previewFallback = previewEntry ? toPublicUrl(path.join(previewRoot, previewEntry)) : null

    const override = trackMeta[fileName] || trackMeta[`source/${fileName}`] || {}
    return {
      index: i + 1,
      title: override.title || pTrack?.title || normalizeTrackTitle(fileName),
      artist: override.artist || null,
      album: override.album || null,
      url: pTrack?.url || streamFallback || toPublicUrl(abs),
      streamUrl: pTrack?.url || streamFallback,
      sourceUrl: toPublicUrl(abs),
      previewUrl: pPrev?.url || previewFallback,
      duration: sourceInfo.duration,
      sourceSampleRate: sourceInfo.sampleRate,
      sourceBitDepth: sourceInfo.bitDepth,
      links: { bandcamp: null, soundcloud: null },
      previewable: trackMeta[fileName]?.previewable !== false,
      isMain: trackMeta[fileName]?.isMain === true,
    }
  })
  tracks.push(...(await Promise.all(trackPromises)))

  const covers = (await readdir(coverDir).catch(() => [])).filter(
    (f) => COVER_EXT_RE.test(f) && !/^cover-preview\./i.test(f),
  )
  const coverAbs = covers[0] ? path.join(coverDir, covers[0]) : null
  const notes = (await readFile(notesFile, 'utf8').catch(() => '')).trim()

  // Read release type from .release-type file, fallback to album
  const releaseTypeFile = path.join(albumDir, '.release-type')
  const releaseType = await readFile(releaseTypeFile, 'utf8')
    .catch(() => 'album')
    .then((t) => t.trim())

  // Read release date from .release-date file, fallback to parsing from notes or current date
  const releaseDateFile = path.join(albumDir, '.release-date')
  const releaseDate =
    (await readFile(releaseDateFile, 'utf8')
      .catch(() => '')
      .then((d) => d.trim())) ||
    parseDateFromNotes(notes) ||
    (() => {
      const d = new Date()
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
    })()

  // Read hidden flag from .release-hidden file
  const hiddenFile = path.join(albumDir, '.release-hidden')
  const isHidden = await readFile(hiddenFile, 'utf8')
    .catch(() => '')
    .then((h) => h.trim() === 'true')

  // Read artist from .artist file (required per release). Missing/empty values
  // fall back to the platform act so filters never get a blank option.
  const artistFile = path.join(albumDir, '.artist')
  const rawArtist = (await readFile(artistFile, 'utf8').catch(() => '')).trim()
  const artist = rawArtist || 'D7TUN6'
  if (!rawArtist) console.warn(`[generate-releases] no .artist file in ${albumName}, using D7TUN6`)
  // Optional .artist-slug override; otherwise derive it from the display name.
  const artistSlugFile = path.join(albumDir, '.artist-slug')
  const artistSlug =
    (await readFile(artistSlugFile, 'utf8').catch(() => '')).trim() ||
    slugify(artist) ||
    'd7tun6'

  // Read genres from .genre file (JSON: { main: string[], sub: string[] })
  const genreFile = path.join(albumDir, '.genre')
  let genres: { main: string[]; sub: string[] } = { main: [], sub: [] }
  try {
    const raw = await readFile(genreFile, 'utf8')
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      genres = {
        main: Array.isArray(parsed.main)
          ? parsed.main.map((s: string) => String(s).trim().toLowerCase()).filter(Boolean)
          : [],
        sub: Array.isArray(parsed.sub)
          ? parsed.sub.map((s: string) => String(s).trim().toLowerCase()).filter(Boolean)
          : [],
      }
    }
  } catch {}
  // Backward compat: derive legacy genre from genres
  const genreEn = genres.main[0] || 'electronic'
  const genreRu = genres.main[0] || 'electronic'

  const coverFallbackAbs = coverAbs ?? path.join(ROOT, 'public', 'media', 'background', 'bg.jpg')
  const coverPreviewAbs = path.join(coverDir, 'cover-preview.webp')

  return {
    slug: slugify(dirName),
    albumName,
    sourceDirName: dirName,
    artist,
    artistSlug,
    coverUrl: toPublicUrl(coverFallbackAbs),
    coverPreviewUrl: (await exists(coverPreviewAbs)) ? toPublicUrl(coverPreviewAbs) : null,
    releaseDate,
    releaseType,
    notes,
    genre: { en: genreEn, ru: genreRu },
    genres,
    playlistM3uUrl: (await exists(path.join(playlistsDir, 'full.m3u')))
      ? toPublicUrl(path.join(playlistsDir, 'full.m3u'))
      : null,
    playlistM3u8Url: (await exists(path.join(playlistsDir, 'full.m3u8')))
      ? toPublicUrl(path.join(playlistsDir, 'full.m3u8'))
      : null,
    previewPlaylistM3uUrl: (await exists(path.join(playlistsDir, 'preview.m3u')))
      ? toPublicUrl(path.join(playlistsDir, 'preview.m3u'))
      : null,
    previewPlaylistM3u8Url: (await exists(path.join(playlistsDir, 'preview.m3u8')))
      ? toPublicUrl(path.join(playlistsDir, 'preview.m3u8'))
      : null,
    tracks,
    links,
    hidden: isHidden,
  }
}

async function generateManifest(musicRoot: string, outPath: string, force: boolean, label: string): Promise<void> {
  const entries = await readdir(musicRoot, { withFileTypes: true }).catch(() => [])
  const albumNames = entries
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  if (albumNames.length === 0) {
    // Image builds and partial checkouts may not have every media collection
    // mounted; keep an existing manifest instead of replacing it with an empty
    // one.
    try {
      const existing = JSON.parse(await readFile(outPath, 'utf8')) as { releases?: unknown[] }
      if (Array.isArray(existing.releases) && existing.releases.length > 0) {
        console.log(`Kept existing ${label} manifest (${existing.releases.length} releases); ${musicRoot} is empty`)
        return
      }
    } catch {
      /* no existing manifest */
    }
  }
  const allReleases: Release[] = []
  for (const name of albumNames) allReleases.push(await buildRelease(musicRoot, name, force))
  // Filter out hidden releases from public manifest
  const releases = allReleases.filter((r) => !r.hidden)
  const payload = { generatedAt: new Date().toISOString(), releases }
  // Atomic write: write to temp file, then rename to prevent partial reads
  await mkdir(path.dirname(outPath), { recursive: true })
  const tmpPath = outPath + '.tmp'
  await writeFile(tmpPath, `${JSON.stringify(payload, null, 2)}\n`)
  await rename(tmpPath, outPath)
  console.log(`Generated ${releases.length} ${label} releases (${allReleases.length - releases.length} hidden)`)
  for (const r of releases) console.log(`- ${r.albumName} -> ${r.slug} (${r.tracks.length} tracks)`)
}

async function main() {
  const force = process.argv.includes('--force')
  if (process.env.MUSIC_ROOT || process.env.RELEASE_MANIFEST_OUT) {
    const musicRoot = process.env.MUSIC_ROOT || COLLECTIONS[0].root
    const outPath = process.env.RELEASE_MANIFEST_OUT
      ? path.resolve(process.env.RELEASE_MANIFEST_OUT)
      : COLLECTIONS[0].out
    await generateManifest(musicRoot, outPath, force, 'music')
    return
  }
  for (const collection of COLLECTIONS) {
    await generateManifest(collection.root, collection.out, force, collection.label)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
