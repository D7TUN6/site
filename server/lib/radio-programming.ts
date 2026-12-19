import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'
import { likeCounts, listJingles, type RadioJingle } from './radio-stats.js'

const runFile = promisify(execFile)
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'

export const PLAYLIST_DIR = path.join('public', 'media', 'radio', 'playlists')
export const JINGLE_DIR = path.join('public', 'media', 'radio', 'jingles')
export const NIGHT_DIR = path.join('public', 'media', 'radio', 'night')

export type RadioBucket = 'heavy_rotation' | 'deep_cuts' | 'rejected'

export type RadioTrack = {
  trackKey: string
  releaseSlug: string
  trackIndex: number | null
  title: string
  artist: string
  album: string
  year: string
  coverUrl: string
  sourceUrl: string
  filePath: string
  duration: number
  genre: string
  bucket: RadioBucket
  night: boolean
  bpm: number
  danceability: number
  onsetRate: number
  likes: number
}

export type RadioCatalog = {
  tracks: RadioTrack[]
  rejected: RadioTrack[]
  heavy: RadioTrack[]
  deep: RadioTrack[]
  night: RadioTrack[]
  generatedAt: string | null
  analysed: number
}

export type NightBed = { file: string; title: string; trackKey: string; duration: number }

export const NIGHT_BEDS: NightBed[] = [
  { file: 'night-bed-01.ogg', title: 'night transmission 01', trackKey: 'sys:night-01', duration: 120 },
  { file: 'night-bed-02.ogg', title: 'night transmission 02', trackKey: 'sys:night-02', duration: 120 },
]

type AnalysisTrack = {
  trackKey?: string
  releaseSlug?: string
  trackIndex?: number | null
  title?: string
  album?: string
  artist?: string
  year?: string
  coverUrl?: string
  sourceUrl?: string
  duration?: number
  genre?: string
  bpm?: number
  danceability?: number
  onsetRate?: number
  lead_quiet_s?: number
  quiet_intro_s?: number
  abrupt_end?: boolean
  intro_buildup?: boolean
}

type AnalysisFile = { generatedAt?: string; tracks?: AnalysisTrack[] }

type ManifestTrack = { index?: number; title: string; sourceUrl: string | null; duration?: number }
type ManifestRelease = {
  slug?: string
  sourceDirName?: string
  albumName?: string
  artist?: string
  coverUrl?: string
  coverPreviewUrl?: string
  releaseDate?: string
  tracks: ManifestTrack[]
}

function yearOf(release: ManifestRelease): string {
  const date = String(release.releaseDate || '')
  const match = date.match(/(\d{4})/)
  return match ? match[1] : ''
}

function normalisePath(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function classifyTrack(a: AnalysisTrack, duration: number): { bucket: RadioBucket; night: boolean } {
  const rejected =
    duration < 45 ||
    Boolean(a.abrupt_end) ||
    (a.quiet_intro_s ?? 0) > 20 ||
    (a.lead_quiet_s ?? 0) > 20
  if (rejected) return { bucket: 'rejected', night: false }

  const onset = a.onsetRate ?? 0
  const bpm = a.bpm ?? 0
  const dance = a.danceability ?? 0
  const night = duration >= 60 && (onset < 2.2 || (bpm > 0 && bpm < 92 && dance < 1.05))

  // Energetic, immediate material goes in heavy rotation. Everything else
  // that still works as a standalone track stays in deep cuts.
  const heavy = duration >= 60 && bpm >= 90 && (onset >= 2.4 || dance >= 1.15)
  return { bucket: heavy ? 'heavy_rotation' : 'deep_cuts', night }
}

type ManifestCollection = 'music' | 'analogue' | 'exethyl'

const MANIFEST_COLLECTIONS: Array<{ collection: ManifestCollection; file: string }> = [
  { collection: 'music', file: 'release-manifest.json' },
  { collection: 'analogue', file: 'analogue-manifest.json' },
  { collection: 'exethyl', file: 'exethyl-manifest.json' },
]

function stringSeed(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seededChance(seed: number, key: string, probability: number): boolean {
  return mulberry32((seed ^ stringSeed(key)) >>> 0)() < probability
}

export async function loadRadioCatalog(root: string): Promise<RadioCatalog> {
  const analysisPath = path.join(root, 'src', 'generated', 'radio-analysis.json')

  let analysis: AnalysisFile = {}
  try {
    analysis = JSON.parse(await readFile(analysisPath, 'utf8')) as AnalysisFile
  } catch {
    analysis = {}
  }
  const bySource = new Map<string, AnalysisTrack>()
  for (const track of analysis.tracks || []) {
    if (track.sourceUrl) bySource.set(track.sourceUrl, track)
  }

  const tracks: RadioTrack[] = []
  const analogueSeed = daySeed()
  for (const { collection, file } of MANIFEST_COLLECTIONS) {
    let releases: ManifestRelease[] = []
    try {
      const parsed = JSON.parse(
        await readFile(path.join(root, 'src', 'generated', file), 'utf8'),
      ) as { releases?: ManifestRelease[] }
      releases = Array.isArray(parsed.releases) ? parsed.releases : []
    } catch {
      releases = []
    }
    for (const release of releases) {
      const releaseSlug = release.slug || release.sourceDirName || ''
      const album = release.albumName || release.sourceDirName || ''
      const artist = release.artist || 'D7TUN6'
      const coverUrl = release.coverPreviewUrl || release.coverUrl || ''
      const year = yearOf(release)
      for (const track of release.tracks || []) {
        if (!track.sourceUrl) continue
        const filePath = path.resolve(root, 'public', normalisePath(track.sourceUrl).replace(/^\/+/, ''))
        if (!existsSync(filePath)) continue
        const a = bySource.get(track.sourceUrl) || {}
        const duration = Number(a.duration ?? track.duration ?? 0)
        const baseKey = a.trackKey || `${releaseSlug}:${track.index ?? track.title}`
        const trackKey = collection === 'music' ? baseKey : `${collection}:${baseKey}`
        if (collection === 'analogue' && !seededChance(analogueSeed, trackKey, 0.3)) continue
        const { bucket, night } = classifyTrack(a, duration)
        const baseTitle = a.title || track.title
        const title =
          collection === 'analogue' && !/\(analog\)$/i.test(baseTitle.trim())
            ? `${baseTitle} (ANALOG)`
            : baseTitle
        tracks.push({
          trackKey,
          releaseSlug: a.releaseSlug || releaseSlug,
          trackIndex: a.trackIndex ?? track.index ?? null,
          title,
          artist: a.artist || artist,
          album: a.album || album,
          year: a.year || year,
          coverUrl: a.coverUrl || coverUrl,
          sourceUrl: track.sourceUrl,
          filePath,
          duration,
          genre: a.genre || 'electronic',
          bucket,
          night,
          bpm: Number(a.bpm ?? 0),
          danceability: Number(a.danceability ?? 0),
          onsetRate: Number(a.onsetRate ?? 0),
          likes: 0,
        })
      }
    }
  }

  return {
    tracks,
    rejected: tracks.filter((t) => t.bucket === 'rejected'),
    heavy: tracks.filter((t) => t.bucket === 'heavy_rotation'),
    deep: tracks.filter((t) => t.bucket === 'deep_cuts'),
    night: tracks.filter((t) => t.bucket !== 'rejected' && t.night),
    generatedAt: analysis.generatedAt || null,
    analysed: (analysis.tracks || []).length,
  }
}

/** Attach live like counts so playlist weighting reflects listener feedback. */
export async function loadWeightedCatalog(root: string, db: DatabaseSync | null): Promise<RadioCatalog> {
  const catalog = await loadRadioCatalog(root)
  if (!db) return catalog
  const counts = likeCounts(db)
  for (const track of catalog.tracks) track.likes = counts.get(track.trackKey) || 0
  return catalog
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function daySeed(): number {
  const d = new Date()
  return Number(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`)
}

/** Likes duplicate a track in the playlist; a liked track comes up twice as often. */
function weightedTracks(tracks: RadioTrack[], seed: number): RadioTrack[] {
  const out: RadioTrack[] = []
  for (const track of tracks) {
    const weight = 1 + Math.min(4, Math.floor(track.likes / 2))
    for (let i = 0; i < weight; i++) out.push(track)
  }
  const rand = mulberry32(seed)
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  // Avoid the weighted copy sitting next to its original.
  for (let i = 1; i < out.length; i++) {
    if (out[i].trackKey !== out[i - 1].trackKey) continue
    const swap = out.findIndex((t, j) => j > i && t.trackKey !== out[i - 1].trackKey)
    if (swap !== -1) [out[i], out[swap]] = [out[swap], out[i]]
  }
  return out
}

function metaValue(value: string): string {
  return value.replace(/["\r\n]/g, ' ').replace(/,/g, ';').trim()
}

function entry(track: RadioTrack): string {
  return [
    `#EXTINF:${Math.max(1, Math.round(track.duration))},${metaValue(track.artist)} - ${metaValue(track.title)}`,
    `annotate:title="${metaValue(track.title)}",artist="${metaValue(track.artist)}",album="${metaValue(track.album)}",year="${metaValue(track.year)}",cover="${metaValue(track.coverUrl)}",track_key="${metaValue(track.trackKey)}",genre="${metaValue(track.genre)}",bucket="${track.bucket}":${track.filePath}`,
  ].join('\n')
}

function jingleEntry(jingle: RadioJingle, jingleDir: string): string | null {
  const file = path.join(jingleDir, jingle.fileName)
  if (!existsSync(file)) return null
  return [
    '#EXTINF:10,d7tun6 fm - station ident',
    `annotate:title="[sys_id // 04]",artist="d7tun6 fm",album="",year="",cover="",track_key="sys:jingle:${metaValue(jingle.slug)}",genre="station-id":${file}`,
  ].join('\n')
}

function bedEntry(bed: NightBed, nightDir: string): string {
  return [
    `#EXTINF:${bed.duration},d7tun6 - ${bed.title}`,
    `annotate:title="${metaValue(bed.title)}",artist="d7tun6",album="nocturne",year="",cover="",track_key="${bed.trackKey}",genre="ambient-drone",bucket="field_recordings":${path.join(nightDir, bed.file)}`,
  ].join('\n')
}

async function writePlaylist(root: string, name: string, header: string, lines: string[]): Promise<void> {
  const dir = path.join(root, PLAYLIST_DIR)
  await mkdir(dir, { recursive: true })
  const target = path.join(dir, `${name}.m3u8`)
  const tmp = `${target}.tmp-${process.pid}`
  await writeFile(tmp, `#EXTM3U\n# ${header}\n${lines.filter(Boolean).join('\n')}\n`, 'utf8')
  await rename(tmp, target)
}

export type BuildResult = {
  heavy: number
  deep: number
  night: number
  jingles: number
  rejected: number
  playlistDir: string
}

export async function buildRadioPlaylists(root: string, db: DatabaseSync | null): Promise<BuildResult> {
  const catalog = await loadWeightedCatalog(root, db)
  await makeRadioAssetsReadable(
    root,
    [...catalog.heavy, ...catalog.deep, ...catalog.night].map((track) => track.filePath),
  )
  const jingleDir = path.join(root, JINGLE_DIR)
  const nightDir = path.join(root, NIGHT_DIR)

  const jingles = (db ? listJingles(db) : []).filter((j) => j.enabled)
  const jingleLines = jingles.map((j) => jingleEntry(j, jingleDir)).filter((x): x is string => Boolean(x))

  const seed = daySeed()
  const heavy = weightedTracks(catalog.heavy, seed + 1)
  const deep = weightedTracks(catalog.deep, seed + 2)
  const nightTracks = weightedTracks(catalog.night, seed + 3)
  const availableBeds = NIGHT_BEDS.filter((bed) => existsSync(path.join(nightDir, bed.file)))

  await writePlaylist(root, 'heavy_rotation', `heavy rotation - ${heavy.length} entries`, heavy.map(entry))
  await writePlaylist(root, 'deep_cuts', `deep cuts - ${deep.length} entries`, deep.map(entry))
  await writePlaylist(root, 'jingles', `station idents - ${jingleLines.length} entries`, jingleLines)
  await writePlaylist(
    root,
    'field_recordings',
    `night block - ${nightTracks.length} tracks + ${availableBeds.length} beds`,
    [...nightTracks.map(entry), ...availableBeds.map((bed) => bedEntry(bed, nightDir))],
  )
  await writePlaylist(
    root,
    'hour_collage',
    'top of hour collage',
    [
      '#EXTINF:15,d7tun6 fm - top of hour',
      `annotate:title="[sys_id // 04]",artist="d7tun6 fm",album="",year="",cover="",track_key="sys:hour",genre="station-id":${path.join(jingleDir, 'hour-collage.wav')}`,
    ],
  )

  return {
    heavy: catalog.heavy.length,
    deep: catalog.deep.length,
    night: catalog.night.length,
    jingles: jingleLines.length,
    rejected: catalog.rejected.length,
    playlistDir: path.join(root, PLAYLIST_DIR),
  }
}

async function renderJingle(root: string, jingle: RadioJingle): Promise<void> {
  const out = path.join(root, JINGLE_DIR, jingle.fileName)
  await mkdir(path.dirname(out), { recursive: true })
  const payload = {
    out,
    text: jingle.text,
    variant: jingle.variant,
    speed: jingle.speed,
    pitch: jingle.pitch,
    throat: jingle.throat,
    mouth: jingle.mouth,
  }
  await runFile(process.execPath, [path.join(root, 'scripts', 'radio', 'generate-jingle.mjs'), 'jingle', JSON.stringify(payload)], {
    cwd: root,
    timeout: 60_000,
  })
}

async function renderCollage(root: string, jingles: RadioJingle[]): Promise<void> {
  const files = jingles
    .map((j) => path.join(root, JINGLE_DIR, j.fileName))
    .filter((f) => existsSync(f))
    .slice(0, 4)
  if (files.length === 0) return
  const out = path.join(root, JINGLE_DIR, 'hour-collage.wav')
  await runFile(process.execPath, [path.join(root, 'scripts', 'radio', 'generate-jingle.mjs'), 'collage', JSON.stringify({ out, files })], {
    cwd: root,
    timeout: 90_000,
  })
}

async function renderBeds(root: string): Promise<void> {
  const dir = path.join(root, NIGHT_DIR)
  await mkdir(dir, { recursive: true })
  for (let i = 0; i < NIGHT_BEDS.length; i++) {
    const bed = NIGHT_BEDS[i]
    const out = path.join(dir, bed.file)
    if (existsSync(out)) continue
    await runFile(process.execPath, [path.join(root, 'scripts', 'radio', 'generate-jingle.mjs'), 'bed', JSON.stringify({ out, duration: bed.duration, seed: i + 1 })], {
      cwd: root,
      timeout: 90_000,
    })
  }
}

async function renderSilence(root: string): Promise<void> {
  const out = path.join(root, JINGLE_DIR, 'silence.wav')
  if (existsSync(out)) return
  const sampleRate = 44100
  const dataSize = sampleRate * 10 * 2
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  await writeFile(out, buf)
}

async function renderStandby(root: string): Promise<void> {
  const out = path.join(root, 'public', 'media', 'radio', 'standby.wav')
  if (existsSync(out)) return
  await mkdir(path.dirname(out), { recursive: true })
  const payload = {
    out,
    text: 'please standby: radio is rewinding',
    variant: 'cassette',
    speed: 72,
    pitch: 64,
    throat: 128,
    mouth: 128,
  }
  await runFile(process.execPath, [path.join(root, 'scripts', 'radio', 'generate-jingle.mjs'), 'jingle', JSON.stringify(payload)], {
    cwd: root,
    timeout: 60_000,
  })
}

async function needsRender(root: string, jingle: RadioJingle): Promise<boolean> {
  try {
    const info = await stat(path.join(root, JINGLE_DIR, jingle.fileName))
    return info.mtimeMs < jingle.updatedAt
  } catch {
    return true
  }
}

/**
 * Liquidsoap runs under a different dynamic user and reads the generated
 * idents/beds directly from disk (the site service umask is 077). Make the
 * radio asset tree group/other readable so the radio can open it while the
 * rest of the site's generated data stays private.
 */
async function makeRadioAssetsReadable(root: string, trackFiles: string[] = []): Promise<void> {
  // Music uploads can land with the site umask (0600/0700). Liquidsoap runs
  // as a dynamic user, so grant read/traverse additively without tightening
  // modes that other tooling already relies on.
  const mediaRoot = path.join(root, 'public', 'media')
  const musicDirs = new Set<string>()
  for (const file of trackFiles) {
    if (!file.startsWith(mediaRoot + path.sep)) continue
    for (let dir = path.dirname(file); dir.startsWith(mediaRoot); dir = path.dirname(dir)) {
      musicDirs.add(dir)
      if (dir === mediaRoot) break
    }
  }
  for (const dir of musicDirs) {
    try {
      const info = await stat(dir)
      const mode = info.mode & 0o7777
      if ((mode & 0o555) !== 0o555) await chmod(dir, mode | 0o555)
    } catch {
      /* directory vanished mid-rebuild */
    }
  }
  for (const file of trackFiles) {
    try {
      const info = await stat(file)
      const mode = info.mode & 0o7777
      if ((mode & 0o444) !== 0o444) await chmod(file, mode | 0o444)
    } catch {
      /* track vanished mid-rebuild */
    }
  }

  try {
    await chmod(path.join(root, 'public', 'media', 'radio', 'standby.wav'), 0o644)
  } catch {
    /* standby file is generated later on a cold start */
  }

  const dirs = [path.join(root, JINGLE_DIR), path.join(root, NIGHT_DIR)]
  for (const dir of dirs) {
    try {
      await chmod(dir, 0o755)
      for (const name of await readdir(dir)) {
        const file = path.join(dir, name)
        try {
          const info = await stat(file)
          await chmod(file, info.isDirectory() ? 0o755 : 0o644)
        } catch {
          /* skip a file that vanished mid-scan */
        }
      }
    } catch {
      /* the directory may not exist yet on a cold start */
    }
  }
}

/**
 * Generate everything the liquidsoap side expects to exist: the SAM idents,
 * the top-of-hour collage, the ambient night beds, and the playlists.
 */
export async function ensureRadioAssets(root: string, db: DatabaseSync | null): Promise<BuildResult> {
  await mkdir(path.join(root, JINGLE_DIR), { recursive: true })
  await mkdir(path.join(root, NIGHT_DIR), { recursive: true })

  if (db) {
    const jingles = listJingles(db).filter((j) => j.enabled)
    for (const jingle of jingles) {
      if (await needsRender(root, jingle)) {
        try {
          await renderJingle(root, jingle)
        } catch (err) {
          console.error(`radio: failed to render jingle ${jingle.slug}`, err)
        }
      }
    }
    try {
      await renderCollage(root, jingles)
    } catch (err) {
      console.error('radio: failed to render top-of-hour collage', err)
    }
  }

  try {
    await renderBeds(root)
  } catch (err) {
    console.error('radio: failed to render night beds', err)
  }

  try {
    await renderSilence(root)
  } catch (err) {
    console.error('radio: failed to render silence bed', err)
  }

  try {
    await renderStandby(root)
  } catch (err) {
    console.error('radio: failed to render standby announcement', err)
  }

  await makeRadioAssetsReadable(root)

  return buildRadioPlaylists(root, db)
}

export function findTrackByTitle(catalog: RadioCatalog, title: string): RadioTrack | null {
  const key = title.trim().toLowerCase()
  return catalog.tracks.find((t) => t.title.trim().toLowerCase() === key) || null
}

export function findBedByTitle(title: string): NightBed | null {
  const key = title.trim().toLowerCase()
  return NIGHT_BEDS.find((b) => b.title.toLowerCase() === key) || null
}

export { FFMPEG }
