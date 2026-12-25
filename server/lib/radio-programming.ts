import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { chmod, mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'
import { likeCounts, listJingles, normalizeRadioSpeechText, type RadioJingle } from './radio-stats.js'

const runFile = promisify(execFile)

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const PLAYLIST_DIR = path.join('public', 'media', 'radio', 'playlists')
export const JINGLE_DIR = path.join('public', 'media', 'radio', 'jingles')
export const VOICE_DIR = path.join('public', 'media', 'radio', 'voices')
const NIGHT_DIR = path.join('public', 'media', 'radio', 'night')
export const SCHEDULE_DIR = path.join('public', 'media', 'radio', 'schedules')
export const SSTV_DIR = path.join('public', 'media', 'radio', 'sstv')
const RADIO_DIR = path.join('public', 'media', 'radio')

// A real SSTV transmission starts at the first track boundary after each
// wall-clock half hour. The block is one locked-on card repeated three times
// (concatenated into sstv/<mode>/transmission.wav by sstv.py), preceded by the
// SAM starting voice. The linear schedule entry is what next-up marks.
export const SSTV_TRANSMISSION_OFFSET_MS = 30 * 60 * 1000
export const SSTV_TRANSMISSION_FILE = 'transmission.wav'

export type RadioMode = 'day' | 'night'
export type RadioBucket = 'heavy_rotation' | 'deep_cuts' | 'rejected'
export type RadioDayBucket = 'hard' | 'normal' | 'rejected'
export type RadioNightBucket = 'ambient' | 'light' | 'liminal' | 'none'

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
  dayBucket: RadioDayBucket
  nightBucket: RadioNightBucket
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
  hard: RadioTrack[]
  normal: RadioTrack[]
  ambient: RadioTrack[]
  light: RadioTrack[]
  liminal: RadioTrack[]
  day: RadioTrack[]
  generatedAt: string | null
  analysed: number
}

type NightBed = { file: string; title: string; trackKey: string; duration: number }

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
  bucket?: string
  dayBucket?: string
  nightBucket?: string
  bpm?: number
  danceability?: number
  onsetRate?: number
  spectralCentroid?: number
  zcr?: number
  dynamicComplexity?: number
  lead_quiet_s?: number
  quiet_intro_s?: number
  abrupt_end?: boolean
  intro_buildup?: boolean
}

type AnalysisFile = { generatedAt?: string; tracks?: AnalysisTrack[] }

type ManifestTrack = {
  index?: number
  title: string
  sourceUrl: string | null
  duration?: number
  artist?: string
  album?: string
}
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

function deriveNightBucket(a: AnalysisTrack, duration: number): RadioNightBucket {
  const onset = a.onsetRate ?? 0
  const bpm = a.bpm ?? 0
  const dance = a.danceability ?? 0
  const centroid = a.spectralCentroid ?? 0
  const ambientish = onset < 1.8 && dance < 0.9 && bpm < 105 && centroid < 3200
  if (ambientish || (duration >= 150 && onset < 1.1 && bpm < 90)) return 'ambient'
  // Liminal = uneasy, slow, noisy or half-awake material; light = the rest of
  // the softer night rotation.
  if (onset < 2.6 && (bpm < 115 || centroid < 2500)) return 'liminal'
  return 'light'
}

function dayBucketOf(value: string | undefined): RadioDayBucket | null {
  if (value === 'hard' || value === 'normal' || value === 'rejected') return value
  return null
}

function nightBucketOf(value: string | undefined): RadioNightBucket | null {
  if (value === 'ambient' || value === 'light' || value === 'liminal' || value === 'none') return value
  return null
}

function classifyTrack(a: AnalysisTrack, duration: number): {
  bucket: RadioBucket
  dayBucket: RadioDayBucket
  nightBucket: RadioNightBucket
  night: boolean
} {
  const rejected =
    duration < 45 ||
    Boolean(a.abrupt_end) ||
    (a.quiet_intro_s ?? 0) > 20 ||
    (a.lead_quiet_s ?? 0) > 20 ||
    a.dayBucket === 'rejected'
  if (rejected) return { bucket: 'rejected', dayBucket: 'rejected', nightBucket: 'none', night: false }

  const onset = a.onsetRate ?? 0
  const bpm = a.bpm ?? 0
  const dance = a.danceability ?? 0

  const storedDay = dayBucketOf(a.dayBucket)
  const dayBucket: RadioDayBucket =
    storedDay && storedDay !== 'rejected'
      ? storedDay
      : duration >= 60 && bpm >= 120 && (onset >= 2.4 || dance >= 1.0)
        ? 'hard'
        : duration >= 60 && bpm >= 90 && (onset >= 3.0 || dance >= 1.15)
          ? 'hard'
          : 'normal'
  const nightBucket = nightBucketOf(a.nightBucket) ?? deriveNightBucket(a, duration)
  const bucket: RadioBucket = dayBucket === 'hard' ? 'heavy_rotation' : 'deep_cuts'
  return { bucket, dayBucket, nightBucket, night: nightBucket !== 'none' }
}

type ManifestCollection =
  | { collection: 'music'; file: string }
  | { collection: 'analogue'; file: string }
  | { collection: 'exethyl'; file: string }
  | { collection: 'unreleases'; file: string }

const MANIFEST_COLLECTIONS: ManifestCollection[] = [
  { collection: 'music', file: 'release-manifest.json' },
  { collection: 'analogue', file: 'analogue-manifest.json' },
  { collection: 'exethyl', file: 'exethyl-manifest.json' },
  { collection: 'unreleases', file: 'unreleases-manifest.json' },
]

const AUDIO_EXT_RE = /\.(wav|mp3|flac|ogg|opus|m4a|aac|aiff|aif)$/i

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
        const { bucket, dayBucket, nightBucket, night } = classifyTrack(a, duration)
        // Every analogue copy and every exethyl/unrelease track is included;
        // titles stay the real release titles.
        const title = track.title || a.title || ''
        tracks.push({
          trackKey,
          releaseSlug,
          trackIndex: a.trackIndex ?? track.index ?? null,
          title,
          artist: track.artist || a.artist || artist,
          album: track.album || album,
          year: a.year || year,
          coverUrl,
          sourceUrl: track.sourceUrl,
          filePath,
          duration,
          genre: a.genre || 'electronic',
          bucket,
          dayBucket,
          nightBucket,
          night,
          bpm: Number(a.bpm ?? 0),
          danceability: Number(a.danceability ?? 0),
          onsetRate: Number(a.onsetRate ?? 0),
          likes: 0,
        })
      }
    }
  }

  // Always keep unreleases visible even before its manifest is generated.
  if (!tracks.some((t) => t.trackKey.startsWith('unreleases:'))) {
    const unreleasesRoot = path.join(root, 'public', 'media', 'unreleases')
    for (const slug of await readdir(unreleasesRoot).catch(() => [] as string[])) {
      const dir = path.join(unreleasesRoot, slug)
      let meta: {
        title?: string
        artist?: string
        date?: string
        cover?: string
        tracks?: Array<{ file?: string; title?: string; index?: number }>
      } = {}
      try {
        meta = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8'))
      } catch {
        continue
      }
      let coverUrl = ''
      if (meta.cover) {
        const coverPath = path.join(dir, meta.cover)
        if (existsSync(coverPath)) coverUrl = `/media/unreleases/${slug}/${encodeURIComponent(meta.cover)}`
      }
      let listed = Array.isArray(meta.tracks)
        ? meta.tracks
            .filter((t) => t.file && AUDIO_EXT_RE.test(t.file))
            .map((t) => ({ file: t.file as string, title: t.title || (t.file as string).replace(AUDIO_EXT_RE, '') }))
        : []
      if (listed.length === 0) {
        const files = (await readdir(dir, { withFileTypes: true }).catch(() => []))
          .filter((entry) => entry.isFile() && AUDIO_EXT_RE.test(entry.name))
          .map((entry) => entry.name)
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
        listed = files.map((file) => ({ file, title: file.replace(AUDIO_EXT_RE, '') }))
      }
      let index = 0
      for (const item of listed) {
        const name = item.file
        const filePath = path.join(dir, name)
        if (!existsSync(filePath)) continue
        index++
        const sourceUrl = `/media/unreleases/${slug}/${encodeURIComponent(name)}`
        const a = bySource.get(sourceUrl) || bySource.get(`/media/unreleases/${slug}/${name}`) || {}
        const duration = Number(a.duration ?? 0)
        const title = item.title || name.replace(AUDIO_EXT_RE, '')
        const { bucket, dayBucket, nightBucket, night } = classifyTrack(a, duration)
        tracks.push({
          trackKey: `unreleases:${slug}:${index}`,
          releaseSlug: slug,
          trackIndex: index,
          title,
          artist: meta.artist || 'D7TUN6',
          album: meta.title || slug,
          year: (String(meta.date || '').match(/\d{4}/) || [''])[0],
          coverUrl,
          sourceUrl,
          filePath,
          duration,
          genre: a.genre || 'unreleased',
          bucket,
          dayBucket,
          nightBucket,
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
    rejected: tracks.filter((t) => t.dayBucket === 'rejected'),
    heavy: tracks.filter((t) => t.bucket === 'heavy_rotation'),
    deep: tracks.filter((t) => t.bucket === 'deep_cuts'),
    night: tracks.filter((t) => t.dayBucket !== 'rejected' && t.night),
    hard: tracks.filter((t) => t.dayBucket === 'hard'),
    normal: tracks.filter((t) => t.dayBucket === 'normal'),
    ambient: tracks.filter((t) => t.nightBucket === 'ambient'),
    light: tracks.filter((t) => t.nightBucket === 'light'),
    liminal: tracks.filter((t) => t.nightBucket === 'liminal'),
    day: tracks.filter((t) => t.dayBucket !== 'rejected'),
    generatedAt: analysis.generatedAt || null,
    analysed: (analysis.tracks || []).length,
  }
}

/** Attach live like counts so playlist weighting reflects listener feedback. */
async function loadWeightedCatalog(root: string, db: DatabaseSync | null): Promise<RadioCatalog> {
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

function stringSeed(value: string): number {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const out = items.slice()
  const rand = mulberry32(seed)
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function daySeed(): number {
  const d = new Date()
  return Number(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`)
}

/** Likes duplicate a track; a liked track comes up twice as often. */
function weightedTracks(tracks: RadioTrack[], seed: number): RadioTrack[] {
  const out: RadioTrack[] = []
  for (const track of tracks) {
    const weight = 1 + Math.min(4, Math.floor(track.likes / 2))
    for (let i = 0; i < weight; i++) out.push(track)
  }
  const shuffled = seededShuffle(out, seed)
  for (let i = 1; i < shuffled.length; i++) {
    if (shuffled[i].trackKey !== shuffled[i - 1].trackKey) continue
    const swap = shuffled.findIndex((t, j) => j > i && t.trackKey !== shuffled[i - 1].trackKey)
    if (swap !== -1) [shuffled[i], shuffled[swap]] = [shuffled[swap], shuffled[i]]
  }
  return shuffled
}

function metaValue(value: string): string {
  return value.replace(/["\r\n]/g, ' ').replace(/,/g, ';').trim()
}

function jingleEntry(jingle: RadioJingle, jingleDir: string): string | null {
  const file = path.join(jingleDir, jingle.fileName)
  if (!existsSync(file)) return null
  return [
    '#EXTINF:10,d7tun6 F M - station ident',
    `annotate:title="[sys_id // 04]",artist="d7tun6 F M",album="",year="",cover="",track_key="sys:jingle:${metaValue(jingle.slug)}",genre="station-id":${file}`,
  ].join('\n')
}

export type RadioScheduleEntry = {
  id: string
  kind: 'track' | 'jingle' | 'voice' | 'collage' | 'sstv'
  trackKey: string
  title: string
  artist: string
  album: string
  year: string
  coverUrl: string
  genre: string
  bucket: string
  duration: number
  filePath: string
  isStationId: boolean
  startAt: number
  endAt: number
  startLocal: string
}

export type RadioSchedulePlan = {
  cycleId: string
  mode: RadioMode
  generatedAt: string
  startAt: number
  endAt: number
  entries: RadioScheduleEntry[]
}

type VoiceAsset = { title: string; file: string; slug: string; kind: 'jingle' | 'voice'; isStationId: boolean; duration: number }

function localIso(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function wavDurationSeconds(file: string, fallback: number): Promise<number> {
  try {
    const info = await stat(file)
    if (info.size <= 44) return fallback
    // Read the RIFF header: jingles/voices are 44.1 kHz stereo 16-bit PCM,
    // while SSTV cards are 48 kHz mono 16-bit. Guessing the layout makes the
    // published linear schedule drift from the decoded audio. Keep fractional
    // seconds for the same reason.
    const handle = await open(file, 'r')
    try {
      const buf = Buffer.alloc(Math.min(info.size, 65_536))
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0)
      let offset = 12
      let byteRate = 0
      let dataSize = 0
      while (offset + 8 <= bytesRead) {
        const id = buf.toString('ascii', offset, offset + 4)
        const size = buf.readUInt32LE(offset + 4)
        const body = offset + 8
        if (id === 'fmt ' && body + 16 <= bytesRead) {
          const channels = buf.readUInt16LE(body + 2)
          const sampleRate = buf.readUInt32LE(body + 4)
          const bits = buf.readUInt16LE(body + 14)
          byteRate = buf.readUInt32LE(body + 8) || channels * sampleRate * Math.max(1, Math.ceil(bits / 8))
        } else if (id === 'data') {
          dataSize = size
          if (!dataSize || dataSize === 0xffffffff || body + dataSize > info.size) dataSize = info.size - body
          break
        }
        offset = body + size + (size % 2)
      }
      if (byteRate > 0 && dataSize > 0) return Math.max(0.01, dataSize / byteRate)
    } finally {
      await handle.close()
    }
    return Math.max(1, (info.size - 44) / (44100 * 2 * 2))
  } catch {
    /* missing file */
  }
  return fallback
}

// Only station identity idents belong in the looping overlay. Event reports
// ("cycle finished before rebuild", "signal restored", "system error detected",
// "slow scan television transmission starting", mode announcements, etc.) are
// true/false depending on what the station is actually doing, so playing them
// on a timer produces false positives during normal track playback.
const OVERLAY_EVENT_SLUGS = new Set([
  'system-error',
  'end-of-line',
  'rebuilding',
  'signal-restored',
  'slow-scan',
  'day-rotation',
  'night-transmission',
  'status-hold',
  'status-online',
  'status-rebuild',
  'status-ready',
  'status-day',
  'status-night',
  'status-sstv',
  'status-on-air',
  'status-sam',
  'status-freq',
  'hour-collage',
  'sstv-transmission',
])

const OVERLAY_EVENT_TEXT_RE =
  /(system error|rebuild|restored|holding transmission|before rebuild|transmission ended|end of line|offline|standby|starting|sstv|slow[\s-]*scan|rotation active|new cycle|deploying|signal lost|failure|retry|cycle finished)/i

function isEventStatusMessage(slug: string, text = ''): boolean {
  const key = slug.trim().toLowerCase()
  if (key.startsWith('status-') || key.startsWith('voice-') || OVERLAY_EVENT_SLUGS.has(key)) return true
  return OVERLAY_EVENT_TEXT_RE.test(text)
}

async function collectVoiceAssets(root: string, db: DatabaseSync | null): Promise<VoiceAsset[]> {
  const assets: VoiceAsset[] = []
  if (db) {
    for (const jingle of listJingles(db).filter((j) => j.enabled)) {
      // Event/status lines are never chosen at random; the only status voice
      // that plays on air (status-sstv) is scheduled with a real transmission.
      if (isEventStatusMessage(jingle.slug, jingle.text)) continue
      const file = path.join(root, JINGLE_DIR, jingle.fileName)
      if (!existsSync(file)) continue
      assets.push({
        title: normalizeRadioSpeechText(jingle.text).slice(0, 48),
        file,
        slug: jingle.slug,
        kind: 'jingle',
        isStationId: true,
        duration: await wavDurationSeconds(file, 8),
      })
    }
  }
  return assets
}

function entryFromTrack(track: RadioTrack, entryId: string, startAt: number): RadioScheduleEntry {
  const duration = Math.max(1, Number(track.duration) || 180)
  return {
    id: entryId,
    kind: 'track',
    trackKey: track.trackKey,
    title: track.title,
    artist: track.artist,
    album: track.album,
    year: track.year,
    coverUrl: track.coverUrl,
    genre: track.genre,
    bucket: track.dayBucket === 'hard' ? `hard/${track.nightBucket}` : `normal/${track.nightBucket}`,
    duration,
    filePath: track.filePath,
    isStationId: false,
    startAt,
    endAt: startAt + duration * 1000,
    startLocal: localIso(startAt),
  }
}

function entryFromVoice(asset: VoiceAsset, entryId: string, startAt: number, fallbackDuration = 8): RadioScheduleEntry {
  const isCollage = asset.slug === 'hour-collage' || asset.slug === 'collage'
  const duration = Math.max(1, fallbackDuration === 8 ? asset.duration || fallbackDuration : fallbackDuration)
  return {
    id: entryId,
    kind: isCollage ? 'collage' : asset.kind === 'voice' ? 'voice' : 'jingle',
    trackKey: `sys:${asset.kind === 'voice' ? 'voice' : 'jingle'}:${asset.slug}`,
    title: asset.kind === 'voice' ? `[sys_voice // ${asset.slug}]` : '[sys_id // 04]',
    artist: 'd7tun6 F M',
    album: '',
    year: '',
    coverUrl: '',
    genre: isCollage ? 'station-id' : asset.kind === 'voice' ? 'station-voice' : 'station-id',
    bucket: asset.kind === 'voice' ? 'voice' : 'station-id',
    duration,
    filePath: asset.file,
    isStationId: true,
    startAt,
    endAt: startAt + duration * 1000,
    startLocal: localIso(startAt),
  }
}

function entryFromSstv(asset: VoiceAsset, entryId: string, startAt: number): RadioScheduleEntry {
  return {
    id: entryId,
    kind: 'sstv',
    trackKey: 'sys:sstv:transmission',
    title: 'sstv transmission',
    artist: 'd7tun6 F M',
    album: 'slow scan television',
    year: '',
    coverUrl: '',
    genre: 'sstv',
    bucket: 'sstv',
    duration: asset.duration,
    filePath: asset.file,
    isStationId: true,
    startAt,
    endAt: startAt + asset.duration * 1000,
    startLocal: localIso(startAt),
  }
}

function nextSstvTarget(ms: number): number {
  const hourStart = new Date(ms)
  hourStart.setMinutes(0, 0, 0)
  let target = hourStart.getTime() + SSTV_TRANSMISSION_OFFSET_MS
  if (target < ms) target += 60 * 60 * 1000
  return target
}

function schedulePlaylistEntry(entry: RadioScheduleEntry): string {
  // Liquidsoap fades music tracks in/out without shortening their metadata
  // timeline. Non-track clips still need a small positive fade duration:
  // liq_fade_out="0.0" skips on_end before a track change, and Liquidsoap
  // 2.3.2 then applies a zero-duration fade-out to the following track, muting
  // it until its final fade-out. 0.1s keeps voice/idents effectively unfaded
  // while avoiding that boundary bug and any click.
  const fade = entry.kind === 'track' ? '2.5' : '0.1'
  return [
    `#EXTINF:${entry.duration.toFixed(3)},${metaValue(entry.artist)} - ${metaValue(entry.title)}`,
    `annotate:title="${metaValue(entry.title)}",artist="${metaValue(entry.artist)}",album="${metaValue(entry.album)}",year="${metaValue(entry.year)}",cover="${metaValue(entry.coverUrl)}",track_key="${metaValue(entry.trackKey)}",genre="${metaValue(entry.genre)}",bucket="${metaValue(entry.bucket)}",liq_fade_in="${fade}",liq_fade_out="${fade}":${entry.filePath}`,
  ].join('\n')
}

/**
 * Build one complete, linear, local-time schedule cycle for a mode. Every
 * eligible track appears exactly once (liked tracks get extra airings), with
 * a top-of-hour collage at local hour rollovers. The returned plan carries
 * absolute local start and end times per entry so the UI can report the real
 * next-up list. SAM voices are mixed over the cycle by the looping
 * voice_overlay playlist instead of being inserted as cycle entries, so they
 * never double up with or delay the track schedule.
 */
export async function buildLinearSchedule(
  root: string,
  db: DatabaseSync | null,
  mode: RadioMode,
  startAt: number,
  nonce = 0,
): Promise<RadioSchedulePlan> {
  const catalog = await loadWeightedCatalog(root, db)
  const seed = (daySeed() + stringSeed(mode) + nonce * 7919) >>> 0

  const extraAirings = (tracks: RadioTrack[]): RadioTrack[] => {
    const extras: RadioTrack[] = []
    for (const track of tracks) {
      const extra = Math.min(4, Math.floor(track.likes / 2))
      for (let i = 0; i < extra; i++) extras.push(track)
    }
    return seededShuffle(extras, seed + 4)
  }

  let pool: RadioTrack[]
  if (mode === 'night') {
    const order = ['ambient', 'light', 'liminal'] as const
    const buckets = order.map((b) => seededShuffle(catalog[b], seed + stringSeed(b)))
    // Interleave the three night colours so the block moves rather than
    // spending an hour in one bucket. Every eligible night track appears once.
    const interleaved: RadioTrack[] = []
    let index = 0
    while (true) {
      let added = false
      for (const bucket of buckets) {
        if (index < bucket.length) {
          interleaved.push(bucket[index])
          added = true
        }
      }
      if (!added) break
      index++
    }
    interleaved.push(...extraAirings(catalog.night))
    pool = interleaved.length > 0 ? interleaved : weightedTracks(catalog.day, seed + 3)
  } else {
    // Day rotation: mix hard and normal, all tracks once; likes add airings.
    const hard = seededShuffle(catalog.hard, seed + 1)
    const normal = seededShuffle(catalog.normal, seed + 2)
    const interleaved: RadioTrack[] = []
    let h = 0
    let n = 0
    while (h < hard.length || n < normal.length) {
      // roughly 2 hard : 3 normal, never duplicating a track in the base pass
      if (h < hard.length && (n >= normal.length || h * 3 <= n * 2)) interleaved.push(hard[h++])
      else if (n < normal.length) interleaved.push(normal[n++])
      else if (h < hard.length) interleaved.push(hard[h++])
    }
    interleaved.push(...extraAirings(catalog.day))
    pool = interleaved.length > 0 ? interleaved : weightedTracks(catalog.tracks, seed + 5)
  }
  if (pool.length === 0) pool = seededShuffle(catalog.tracks, seed + 6)

  const collageFile = path.join(root, JINGLE_DIR, 'hour-collage.wav')
  const hasCollage = existsSync(collageFile)
  const collageAsset: VoiceAsset | null = hasCollage
    ? {
        title: 'top of hour',
        file: collageFile,
        slug: 'hour-collage',
        kind: 'jingle',
        isStationId: true,
        duration: await wavDurationSeconds(collageFile, 15),
      }
    : null

  // The transmission itself is real audio on the main stream: one locked-on
  // card repeated three times. Only when that block exists do we schedule its
  // starting voice, so the "transmission starting" line can never play on its
  // own from the overlay or a stale cycle.
  const sstvTransmissionFile = path.join(root, SSTV_DIR, mode, SSTV_TRANSMISSION_FILE)
  const sstvTransmission: VoiceAsset | null = existsSync(sstvTransmissionFile)
    ? {
        title: 'sstv transmission',
        file: sstvTransmissionFile,
        slug: 'sstv-transmission',
        kind: 'voice',
        isStationId: true,
        duration: await wavDurationSeconds(sstvTransmissionFile, 381),
      }
    : null
  const sstvVoiceFile = path.join(root, VOICE_DIR, 'status-sstv.wav')
  const sstvVoice: VoiceAsset | null = sstvTransmission && existsSync(sstvVoiceFile)
    ? {
        title: 'sstv starting',
        file: sstvVoiceFile,
        slug: 'status-sstv',
        kind: 'voice',
        isStationId: true,
        duration: await wavDurationSeconds(sstvVoiceFile, 4.5),
      }
    : null
  let sstvTarget = sstvTransmission ? nextSstvTarget(startAt) : Infinity

  const entries: RadioScheduleEntry[] = []
  const entryPrefix = `${mode}-${nonce}`
  let cursor = startAt
  let sequence = 0
  const nextEntry = (entry: RadioScheduleEntry) => {
    entry.startAt = cursor
    entry.endAt = cursor + entry.duration * 1000
    entry.startLocal = localIso(entry.startAt)
    cursor = entry.endAt
    entries.push(entry)
    sequence++
  }

  let lastHour = new Date(cursor).getHours()
  for (let poolIndex = 0; poolIndex < pool.length; poolIndex++) {
    const track = pool[poolIndex]
    // Insert top-of-hour collage when the local hour rolls over.
    const currentHour = new Date(cursor).getHours()
    if (collageAsset && currentHour !== lastHour) {
      lastHour = currentHour
      nextEntry(entryFromVoice(collageAsset, `${entryPrefix}-${sequence}`, cursor, collageAsset.duration))
    }

    // Start a real SSTV transmission at the first track boundary at/after the
    // wall-clock half hour: the SAM starting voice introduces the actual SSTV
    // card block, and next-up marks that entry as an SSTV transmission.
    while (sstvTransmission && cursor >= sstvTarget) {
      if (sstvVoice) nextEntry(entryFromVoice(sstvVoice, `${entryPrefix}-${sequence}`, cursor, sstvVoice.duration))
      nextEntry(entryFromSstv(sstvTransmission, `${entryPrefix}-${sequence}`, cursor))
      sstvTarget = nextSstvTarget(cursor + 1)
    }

    nextEntry(entryFromTrack(track, `${entryPrefix}-${sequence}`, cursor))
  }

  // If a mode pool is tiny, extend with the same deterministic order so a
  // cycle is never a one-track stub.
  if (entries.filter((e) => e.kind === 'track').length < 2 && pool.length > 0) {
    for (const track of pool) {
      nextEntry(entryFromTrack(track, `${entryPrefix}-${sequence}`, cursor))
    }
  }

  return {
    cycleId: `${mode}-${startAt}-${nonce}`,
    mode,
    generatedAt: new Date().toISOString(),
    startAt,
    endAt: cursor,
    entries,
  }
}

export async function writeScheduleJson(root: string, plan: RadioSchedulePlan): Promise<void> {
  const dir = path.join(root, SCHEDULE_DIR)
  await mkdir(dir, { recursive: true })
  const planPath = path.join(dir, `${plan.mode}.json`)
  const tmpPlan = `${planPath}.tmp-${process.pid}`
  await writeFile(tmpPlan, `${JSON.stringify(plan, null, 2)}\n`, 'utf8')
  await rename(tmpPlan, planPath)
}

export async function writeSchedulePlan(root: string, plan: RadioSchedulePlan, active: boolean): Promise<void> {
  await writeScheduleJson(root, plan)
  if (active) await writeActiveCyclePlaylist(root, plan)
}

export async function writeActiveCyclePlaylist(root: string, plan: RadioSchedulePlan): Promise<void> {
  const dir = path.join(root, PLAYLIST_DIR)
  await mkdir(dir, { recursive: true })
  const lines = [
    '#EXTM3U',
    `# d7tun6 F M ${plan.mode} cycle ${plan.cycleId}`,
    ...plan.entries.map(schedulePlaylistEntry),
  ]
  const target = path.join(dir, 'broadcast_cycle.m3u8')
  const tmp = `${target}.tmp-${process.pid}`
  await writeFile(tmp, `${lines.join('\n')}\n`, 'utf8')
  await rename(tmp, target)
  const modeTarget = path.join(dir, `${plan.mode}_cycle.m3u8`)
  const modeTmp = `${modeTarget}.tmp-${process.pid}`
  await writeFile(modeTmp, `${lines.join('\n')}\n`, 'utf8')
  await rename(modeTmp, modeTarget)
  await makeRadioAssetsReadable(root, plan.entries.filter((e) => e.kind === 'track' || e.kind === 'sstv').map((e) => e.filePath))
}

export async function readSchedulePlan(root: string, mode: RadioMode): Promise<RadioSchedulePlan | null> {
  try {
    const raw = await readFile(path.join(root, SCHEDULE_DIR, `${mode}.json`), 'utf8')
    return JSON.parse(raw) as RadioSchedulePlan
  } catch {
    return null
  }
}

export async function writePlaceholderPlaylist(root: string): Promise<void> {
  const file = path.join(root, RADIO_DIR, 'placeholder.wav')
  if (!existsSync(file)) return
  const lines = [
    '#EXTM3U',
    '# fallback while the next cycle is rebuilding',
    '#EXTINF:120,d7tun6 - night transmission 01',
    `annotate:title="night transmission 01",artist="d7tun6",album="",year="",cover="",track_key="sys:night-01",genre="ambient-drone":${file}`,
  ]
  const dir = path.join(root, PLAYLIST_DIR)
  await mkdir(dir, { recursive: true })
  const target = path.join(dir, 'placeholder.m3u8')
  const tmp = `${target}.tmp-${process.pid}`
  await writeFile(tmp, `${lines.join('\n')}\n`, 'utf8')
  await rename(tmp, target)
}

export async function writeSstvPlaylists(root: string): Promise<void> {
  const dir = path.join(root, PLAYLIST_DIR)
  const sstvDir = path.join(root, SSTV_DIR)
  await mkdir(dir, { recursive: true })
  for (const mode of ['day', 'night'] as const) {
    const src = path.join(sstvDir, `sstv_${mode}.m3u8`)
    if (!existsSync(src)) continue
    const target = path.join(dir, `sstv_${mode}.m3u8`)
    const tmp = `${target}.tmp-${process.pid}`
    const raw = await readFile(src, 'utf8')
    await writeFile(tmp, raw, 'utf8')
    await rename(tmp, target)
  }
}

export type SstvPlan = {
  title: string
  modes: Record<RadioMode, string[][]>
}

export function buildSstvPlan(
  catalog: RadioCatalog,
  dayEntries: string[],
  nightEntries: string[],
  seed = Date.now(),
): SstvPlan {
  const pickFuture = (pool: RadioTrack[], count: number, offset: number): string[] => {
    const names = pool.map((t) => t.title).filter(Boolean)
    if (names.length === 0) return []
    const rand = mulberry32((seed + offset) >>> 0)
    const out: string[] = []
    const used = new Set<string>()
    for (let attempt = 0; attempt < names.length * 3 && out.length < count; attempt++) {
      const name = names[Math.floor(rand() * names.length)]
      if (used.has(name)) continue
      used.add(name)
      out.push(name)
    }
    return out
  }
  const dayCurrent = dayEntries.slice(0, 3)
  const nightCurrent = nightEntries.slice(0, 3)
  return {
    title: 'D7TUN6 F M',
    modes: {
      day: [
        dayCurrent.length > 0 ? dayCurrent : pickFuture(catalog.day, 3, 11),
        pickFuture(catalog.day, 5, 17),
        pickFuture(catalog.day, 5, 29),
      ].filter((page) => page.length > 0),
      night: [
        nightCurrent.length > 0 ? nightCurrent : pickFuture(catalog.night, 3, 41),
        pickFuture(catalog.night, 5, 53),
        pickFuture(catalog.night, 5, 67),
      ].filter((page) => page.length > 0),
    },
  }
}

export async function renderSstv(root: string, plan: SstvPlan): Promise<boolean> {
  try {
    const sstvDir = path.join(root, SSTV_DIR)
    await mkdir(sstvDir, { recursive: true })
    const planPath = path.join(sstvDir, 'plan.json')
    await writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8')
    const python = process.env.RADIO_SSTV_PYTHON || process.env.RADIO_ESSENTIA_PYTHON || 'python3'
    const script = path.join(root, 'scripts', 'radio', 'sstv.py')
    await runFile(python, [script, '--input', planPath, '--out-dir', sstvDir], {
      cwd: root,
      timeout: 180_000,
      env: { ...process.env, FONT_TITLE: path.join(root, 'scripts/radio/fonts/DejaVuSans-Bold.ttf'), FONT_BODY: path.join(root, 'scripts/radio/fonts/LiberationSerif-Bold.ttf') },
    })
    await writeSstvPlaylists(root)
    await chmodRecursive(sstvDir, 0o755, 0o644)
    return true
  } catch (err) {
    console.error('radio: failed to render SSTV cards', err)
    return false
  }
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
  hard?: number
  normal?: number
  ambient?: number
  light?: number
  liminal?: number
  playlistDir: string
}

export async function buildRadioPlaylists(root: string, db: DatabaseSync | null): Promise<BuildResult> {
  const catalog = await loadWeightedCatalog(root, db)
  await makeRadioAssetsReadable(
    root,
    [...catalog.heavy, ...catalog.deep, ...catalog.night, ...catalog.day].map((track) => track.filePath),
  )
  const jingleDir = path.join(root, JINGLE_DIR)
  const nightDir = path.join(root, NIGHT_DIR)

  const jingles = (db ? listJingles(db) : []).filter((j) => j.enabled)
  const jingleLines = jingles.map((j) => jingleEntry(j, jingleDir)).filter((x): x is string => Boolean(x))
  const voiceAssets = await collectVoiceAssets(root, db)

  const seed = daySeed()
  const heavy = weightedTracks(catalog.heavy, seed + 1)
  const deep = weightedTracks(catalog.deep, seed + 2)
  const nightTracks = weightedTracks(catalog.night, seed + 3)
  const availableBeds = NIGHT_BEDS.filter((bed) => existsSync(path.join(nightDir, bed.file)))

  await writePlaylist(root, 'heavy_rotation', `heavy rotation - ${heavy.length} entries`, heavy.map((track) => [
    `#EXTINF:${Math.max(1, Math.round(track.duration))},${metaValue(track.artist)} - ${metaValue(track.title)}`,
    `annotate:title="${metaValue(track.title)}",artist="${metaValue(track.artist)}",album="${metaValue(track.album)}",year="${metaValue(track.year)}",cover="${metaValue(track.coverUrl)}",track_key="${metaValue(track.trackKey)}",genre="${metaValue(track.genre)}",bucket="${track.bucket}":${track.filePath}`,
  ].join('\n')))
  await writePlaylist(root, 'deep_cuts', `deep cuts - ${deep.length} entries`, deep.map((track) => [
    `#EXTINF:${Math.max(1, Math.round(track.duration))},${metaValue(track.artist)} - ${metaValue(track.title)}`,
    `annotate:title="${metaValue(track.title)}",artist="${metaValue(track.artist)}",album="${metaValue(track.album)}",year="${metaValue(track.year)}",cover="${metaValue(track.coverUrl)}",track_key="${metaValue(track.trackKey)}",genre="${metaValue(track.genre)}",bucket="${track.bucket}":${track.filePath}`,
  ].join('\n')))
  await writePlaylist(root, 'jingles', `station idents - ${jingleLines.length} entries`, jingleLines)
  await writePlaylist(
    root,
    'field_recordings',
    `night block - ${nightTracks.length} tracks + ${availableBeds.length} beds`,
    [...nightTracks.map((track) => [
      `#EXTINF:${Math.max(1, Math.round(track.duration))},${metaValue(track.artist)} - ${metaValue(track.title)}`,
      `annotate:title="${metaValue(track.title)}",artist="${metaValue(track.artist)}",album="${metaValue(track.album)}",year="${metaValue(track.year)}",cover="${metaValue(track.coverUrl)}",track_key="${metaValue(track.trackKey)}",genre="${metaValue(track.genre)}",bucket="${track.bucket}":${track.filePath}`,
    ].join('\n')), ...availableBeds.map((bed) => bedEntry(bed, nightDir))],
  )
  await writePlaylist(
    root,
    'hour_collage',
    'top of hour collage',
    [
      '#EXTINF:15,d7tun6 F M - top of hour',
      `annotate:title="[sys_id // 04]",artist="d7tun6 F M",album="",year="",cover="",track_key="sys:hour",genre="station-id":${path.join(jingleDir, 'hour-collage.wav')}`,
    ],
  )

  // Voice-over bed: intentional SAM station idents are mixed over the main
  // broadcast by liquidsoap, but sparingly. A silent 60s stereo chunk is
  // repeated twelve times before each ident (12 minutes apart).
  const longSilence = path.join(jingleDir, 'silence-long.wav')
  await renderSilenceFile(longSilence, 60)
  const spacerChunks = 12
  const silenceEntry = [
    '#EXTINF:60,d7tun6 F M - silence',
    `annotate:title="",artist="",album="",year="",cover="",track_key="",genre="":${longSilence}`,
  ].join('\n')
  const voiceLines: string[] = []
  for (const asset of voiceAssets) {
    for (let i = 0; i < spacerChunks; i++) voiceLines.push(silenceEntry)
    voiceLines.push(
      `#EXTINF:${asset.duration.toFixed(3)},d7tun6 F M - ${metaValue(asset.title)}`,
      `annotate:title="${metaValue(asset.title)}",artist="d7tun6 F M",album="",year="",cover="",track_key="sys:overlay:${metaValue(asset.slug)}",genre="station-voice":${asset.file}`,
    )
  }
  await writePlaylist(root, 'voice_overlay', `sam voice overlay - ${voiceAssets.length} entries`, voiceLines)

  await writePlaceholderPlaylist(root)

  return {
    heavy: catalog.heavy.length,
    deep: catalog.deep.length,
    night: catalog.night.length,
    jingles: jingleLines.length,
    rejected: catalog.rejected.length,
    hard: catalog.hard.length,
    normal: catalog.normal.length,
    ambient: catalog.ambient.length,
    light: catalog.light.length,
    liminal: catalog.liminal.length,
    playlistDir: path.join(root, PLAYLIST_DIR),
  }
}

async function renderJingle(root: string, jingle: RadioJingle): Promise<void> {
  const out = path.join(root, JINGLE_DIR, jingle.fileName)
  await mkdir(path.dirname(out), { recursive: true })
  const payload = {
    out,
    text: normalizeRadioSpeechText(jingle.text),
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

async function renderVoice(root: string, name: string, text: string, variant: string, speed: number, pitch: number, force = false): Promise<void> {
  const out = path.join(root, VOICE_DIR, `${name}.wav`)
  if (!force && existsSync(out)) return
  await mkdir(path.dirname(out), { recursive: true })
  const payload = {
    out,
    text: normalizeRadioSpeechText(text),
    variant,
    speed,
    pitch,
    throat: 126,
    mouth: 132,
  }
  await runFile(process.execPath, [path.join(root, 'scripts', 'radio', 'generate-jingle.mjs'), 'jingle', JSON.stringify(payload)], {
    cwd: root,
    timeout: 60_000,
  })
}

// Only the SSTV-start announcement is rendered. The old status-rebuild,
// status-hold ("cycle finished before rebuild"), status-online ("signal
// restored") and mode/status idents described transient events that were
// previously pulled into the looping overlay at random and played during
// healthy track playback. Do not bring them back without real event gating.
const STATUS_VOICES: Array<{ name: string; text: string; variant: string; speed: number; pitch: number }> = [
  { name: 'status-sstv', text: 'slow scan television transmission starting. three repeats.', variant: 'radio', speed: 70, pitch: 62 },
]

async function renderStatusVoices(root: string, force = false): Promise<void> {
  await mkdir(path.join(root, VOICE_DIR), { recursive: true })
  for (const voice of STATUS_VOICES) {
    try {
      await renderVoice(root, voice.name, voice.text, voice.variant, voice.speed, voice.pitch, force)
    } catch (err) {
      console.error(`radio: failed to render voice ${voice.name}`, err)
    }
  }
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

async function renderSilenceFile(out: string, seconds: number, force = false): Promise<void> {
  if (!force && existsSync(out)) {
    // Older silence-long.wav files were mono while every SAM WAV is stereo;
    // switching channel layout on each overlay entry forces Liquidsoap to
    // renegotiate its audio frame format mid-stream.
    const header = Buffer.alloc(44)
    const handle = await open(out, 'r').catch(() => null)
    if (handle) {
      try {
        await handle.read(header, 0, header.length, 0)
        if (header.readUInt16LE(22) === 2) return
      } catch {
        /* fall through and rewrite */
      } finally {
        await handle.close()
      }
    }
  }
  const sampleRate = 44100
  const channels = 2
  const bytesPerSample = 2
  const dataSize = sampleRate * seconds * channels * bytesPerSample
  const buf = Buffer.alloc(44 + dataSize)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataSize, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(channels, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * channels * bytesPerSample, 28)
  buf.writeUInt16LE(channels * bytesPerSample, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataSize, 40)
  await writeFile(out, buf)
}

async function renderSilence(root: string): Promise<void> {
  await renderSilenceFile(path.join(root, JINGLE_DIR, 'silence.wav'), 10)
}

async function renderStandby(root: string): Promise<void> {
  const out = path.join(root, RADIO_DIR, 'standby.wav')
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

async function renderPlaceholder(root: string): Promise<void> {
  const out = path.join(root, RADIO_DIR, 'placeholder.wav')
  if (existsSync(out)) return
  const bed = path.join(root, NIGHT_DIR, 'night-bed-01.ogg')
  if (!existsSync(bed)) return
  await mkdir(path.dirname(out), { recursive: true })
  const filter = [
    '[0:a]volume=0.9[bed]',
    'anoisesrc=color=white:amplitude=0.07:duration=120,highpass=f=120,lowpass=f=6000[hum]',
    'sine=frequency=50:duration=120,volume=0.035[tone]',
    '[bed][hum][tone]amix=inputs=3:duration=longest:normalize=0[mixed]',
    '[mixed]afade=t=in:st=0:d=1,afade=t=out:st=118:d=2[a]',
  ].join(';')
  await runFile(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', bed, '-filter_complex', filter, '-map', '[a]', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', out], {
    timeout: 120_000,
  })
}

/** Build a night-coded placeholder card for the UI/schedule when the cycle ends before rebuild. */
export function placeholderEntry(startAt: number): RadioScheduleEntry {
  const bed = NIGHT_BEDS[0]
  return {
    id: `placeholder-${startAt}`,
    kind: 'voice',
    trackKey: bed.trackKey,
    title: bed.title,
    artist: 'd7tun6',
    album: '',
    year: '',
    coverUrl: '',
    genre: 'ambient-drone',
    bucket: 'placeholder',
    duration: bed.duration,
    filePath: path.join('public', 'media', 'radio', 'placeholder.wav'),
    isStationId: false,
    startAt,
    endAt: startAt + bed.duration * 1000,
    startLocal: localIso(startAt),
  }
}

async function needsRender(root: string, jingle: RadioJingle): Promise<boolean> {
  try {
    const info = await stat(path.join(root, JINGLE_DIR, jingle.fileName))
    return info.mtimeMs < jingle.updatedAt
  } catch {
    return true
  }
}

async function chmodRecursive(dir: string, dirMode: number, fileMode: number): Promise<void> {
  try {
    await chmod(dir, dirMode)
    for (const name of await readdir(dir)) {
      const file = path.join(dir, name)
      try {
        const info = await stat(file)
        if (info.isDirectory()) await chmodRecursive(file, dirMode, fileMode)
        else await chmod(file, fileMode)
      } catch {
        /* vanished mid-scan */
      }
    }
  } catch {
    /* directory not created yet */
  }
}

/**
 * Liquidsoap runs under a different dynamic user and reads the generated
 * idents/beds/voices directly from disk (the site service umask is 077). Make
 * the radio asset tree group/other readable so the radio can open it while the
 * rest of the site's generated data stays private.
 */
async function makeRadioAssetsReadable(root: string, trackFiles: string[] = []): Promise<void> {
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

  for (const file of ['standby.wav', 'placeholder.wav']) {
    try {
      await chmod(path.join(root, RADIO_DIR, file), 0o644)
    } catch {
      /* generated later on a cold start */
    }
  }

  for (const dir of [path.join(root, JINGLE_DIR), path.join(root, NIGHT_DIR), path.join(root, VOICE_DIR), path.join(root, SCHEDULE_DIR), path.join(root, SSTV_DIR), path.join(root, PLAYLIST_DIR)]) {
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
 * Generate everything the liquidsoap side expects to exist: the SAM idents and
 * status voices, the top-of-hour collage, the ambient night beds, the
 * placeholder, SSTV cards and the linear schedule assets.
 */
const VOICE_REVISION = 'sam-fm-pauses-v4'
const VOICE_REVISION_FILE = '.voice-revision'

export async function ensureRadioAssets(root: string, db: DatabaseSync | null): Promise<BuildResult> {
  await mkdir(path.join(root, JINGLE_DIR), { recursive: true })
  await mkdir(path.join(root, NIGHT_DIR), { recursive: true })
  await mkdir(path.join(root, VOICE_DIR), { recursive: true })

  const revisionPath = path.join(root, JINGLE_DIR, VOICE_REVISION_FILE)
  const revision = await readFile(revisionPath, 'utf8').catch(() => '')
  const forceVoices = revision.trim() !== VOICE_REVISION

  if (db) {
    const allJingles = listJingles(db)
    const jingles = allJingles.filter((j) => j.enabled)
    for (const jingle of allJingles) {
      if (forceVoices || await needsRender(root, jingle)) {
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
    await renderStatusVoices(root, forceVoices)
  } catch (err) {
    console.error('radio: failed to render SAM status voices', err)
  }
  if (forceVoices) {
    await writeFile(revisionPath, `${VOICE_REVISION}\n`, 'utf8').catch(() => {})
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

  try {
    await renderPlaceholder(root)
  } catch (err) {
    console.error('radio: failed to render placeholder transmission', err)
  }

  await makeRadioAssetsReadable(root)

  const result = await buildRadioPlaylists(root, db)
  try {
    const catalog = await loadRadioCatalog(root)
    const plan = buildSstvPlan(catalog, [], [])
    await renderSstv(root, plan)
  } catch (err) {
    console.error('radio: initial SSTV build failed', err)
  }
  return result
}

export function findTrackByTitle(catalog: RadioCatalog, title: string): RadioTrack | null {
  const key = title.trim().toLowerCase()
  return catalog.tracks.find((t) => t.title.trim().toLowerCase() === key) || null
}

export function findBedByTitle(title: string): NightBed | null {
  const key = title.trim().toLowerCase()
  return NIGHT_BEDS.find((b) => b.title.toLowerCase() === key) || null
}
