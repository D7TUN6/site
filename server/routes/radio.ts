import { readFile } from 'node:fs/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import path from 'node:path'
import { Readable } from 'node:stream'
import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { enforceSameOrigin } from '../lib/request-origin.js'
import {
  buildRadioPlaylists,
  findBedByTitle,
  findTrackByTitle,
  loadRadioCatalog,
  type RadioCatalog,
  type RadioScheduleEntry,
  type RadioTrack,
} from '../lib/radio-programming.js'
import {
  alignScheduleEntryStart,
  findScheduleEntryById,
  findScheduleEntryByTitle,
  getRadioRuntimeState,
  requestRadioRebuild,
  scheduleAfter,
  scheduleUpcoming,
  startRadioScheduler,
} from '../lib/radio-scheduler.js'
import { isLikedBy, likeCounts, listJingles, recordPlay, toggleTrackLike } from '../lib/radio-stats.js'

const ROOT = process.cwd()
const RADIO_DIR = path.join(ROOT, 'public', 'media', 'radio')
const PLAYLIST_DIR = path.join(RADIO_DIR, 'playlists')

// Live Icecast source. The browser plays the same-origin /api/radio/stream
// URL; this process relays loopback ogg so no CORS or public icecast port is
// needed.
const ICECAST_URL = (process.env.RADIO_ICECAST_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
const RADIO_MOUNT = process.env.RADIO_MOUNT || '/stream.ogg'
const SSTV_MOUNT = process.env.RADIO_SSTV_MOUNT || '/sstv.ogg'
const ICECAST_STATUS_URL = process.env.RADIO_ICECAST_STATUS_URL || `${ICECAST_URL}/status-json.xsl`

const PLAYABLE_PLAYLISTS = new Set([
  'heavy_rotation',
  'deep_cuts',
  'jingles',
  'field_recordings',
  'hour_collage',
  'broadcast_cycle',
  'day_cycle',
  'night_cycle',
  'placeholder',
  'voice_overlay',
  'sstv_day',
  'sstv_night',
])

type IcecastTrackEntry = {
  title?: string
  creator?: string
  album?: string
  trackNum?: number
}

type IcecastSource = {
  title?: string
  artist?: string
  album?: string
  genre?: string
  listeners?: number
  stream_start?: string
  stream_start_iso8601?: string
  metadata?: Record<string, string>
  /** Ring buffer of the most recent airings; the current track is last. */
  playlist?: { trackList?: Array<IcecastTrackEntry | null> }
}

async function fetchIcecastSource(): Promise<IcecastSource | null> {
  try {
    const res = await fetch(ICECAST_STATUS_URL, { signal: AbortSignal.timeout(2_000) })
    if (!res.ok) return null
    const data = (await res.json()) as { icestats?: { source?: IcecastSource | IcecastSource[] } }
    const src = data.icestats?.source
    if (!src) return null
    const sources = Array.isArray(src) ? src : [src]
    // Icecast lists the SSTV mount alongside the music stream; always pick the
    // source matching our radio mount, never the first title-bearing entry.
    const mount = (item: IcecastSource): string => {
      const raw = (item as { listenurl?: string }).listenurl || ''
      return raw.replace(/^[a-z]+:\/\/[^/]+/i, '')
    }
    return (
      sources.find((item) => mount(item) === RADIO_MOUNT) ??
      sources.find((item) => mount(item) && mount(item) !== SSTV_MOUNT) ??
      sources.find((item) => item?.title) ??
      sources[0] ??
      null
    )
  } catch {
    return null
  }
}

type RadioScheduleSlot = { day: string; start: string; end: string; label: string }
type RadioState = {
  isLive: boolean
  listeners: number
  currentTrack: string | null
  streamUrl: string
  schedule: RadioScheduleSlot[]
  trackCount: number
  regeneratedAt: string | null
  mode: 'night' | 'day'
  genres: string[]
  analysed: number
}

let schedule: RadioScheduleSlot[] = []
let catalog: RadioCatalog = {
  tracks: [], rejected: [], heavy: [], deep: [], night: [],
  hard: [], normal: [], ambient: [], light: [], liminal: [], day: [],
  generatedAt: null, analysed: 0,
}
let trackByKey = new Map<string, RadioTrack>()

// Icecast reports the current title but not when the track started; remember
// the first time we observed each title to derive an elapsed time. The same
// transition is what records a play exactly once.
let liveTrackKey: string | null = null
let liveScheduleEntryId: string | null = null
let liveStreamKey: string | null = null
let liveTrackStartedAt = 0
let liveTrackDuration = 0
// Icecast keeps the last N airings (current last). A same-title re-airing
// leaves `title` unchanged but still shifts this ring, which is how repeated
// tracks get a fresh boundary instead of an ever-clamped elapsed time.
let liveTrackListSignature: string | null = null
type StickyTrack = {
  title: string
  artist: string
  album: string
  coverUrl: string
  year: string
  trackKey: string
  genre: string
  duration: number
  startedAt: number
}

let lastMusicTrack: StickyTrack | null = null

// listener tracking: client id/ip -> last activity timestamp (ms)
const activeListeners = new Map<string, number>()
const LISTENER_TTL = 120_000
setInterval(() => {
  const now = Date.now()
  for (const [id, ts] of activeListeners) {
    if (now - ts > LISTENER_TTL) activeListeners.delete(id)
  }
}, 30_000).unref()

function getClientIp(req: express.Request): string {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown'
}

function getClientId(req: express.Request): string {
  const raw = req.query?.clientId
  if (typeof raw === 'string' && raw.length > 0 && raw.length < 128) return raw
  return getClientIp(req)
}

async function loadSchedule() {
  try {
    const raw = await readFile(path.join(RADIO_DIR, 'schedule.json'), 'utf-8')
    schedule = JSON.parse(raw) as RadioScheduleSlot[]
  } catch {
    schedule = []
  }
}

function rebuildIndexes() {
  trackByKey = new Map(catalog.tracks.map((t) => [t.trackKey, t]))
}

function isIdentLikeTitle(rawTitle: string): boolean {
  const needle = rawTitle.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!needle) return false
  return (
    needle.includes('[sys_id') ||
    needle.includes('[sys_voice') ||
    /(?:^|\s-\s)station[\s_-]*id(?:ent)?\s*$/.test(needle) ||
    /(?:^|\s-\s)top of hour\s*$/.test(needle)
  )
}

function resolveCatalogTrack(rawTitle: string): { track: RadioTrack; title: string } | null {
  if (isIdentLikeTitle(rawTitle)) return null
  const exact = findTrackByTitle(catalog, rawTitle)
  if (exact) return { track: exact, title: exact.title }
  // Icecast may prefix the act ("D7TUN6 - Acid Tears") or append a suffix.
  const parts = rawTitle.split(' - ')
  for (let i = 1; i < parts.length; i++) {
    const candidate = parts.slice(i).join(' - ')
    const hit = findTrackByTitle(catalog, candidate)
    if (hit) return { track: hit, title: hit.title }
  }
  const needle = rawTitle.trim().toLowerCase().replace(/\s+/g, ' ')
  const suffix = catalog.tracks.find((t) => {
    const candidate = t.title.trim().toLowerCase().replace(/\s+/g, ' ')
    if (!needle.endsWith(candidate)) return false
    const start = needle.length - candidate.length
    return start === 0 || !/[a-z0-9]/.test(needle[start - 1])
  })
  return suffix ? { track: suffix, title: suffix.title } : null
}

async function refreshCatalog(): Promise<void> {
  try {
    catalog = await loadRadioCatalog(ROOT)
    rebuildIndexes()
  } catch (err) {
    console.error('radio: catalog load failed', err)
  }
}

function localHour(): number {
  return new Date().getHours()
}

function mapUpcomingEntry(entry: RadioScheduleEntry) {
  const placeholder = entry.bucket === 'placeholder'
  const sstv = entry.kind === 'sstv'
  return {
    title: sstv
      ? 'sstv transmission'
      : entry.isStationId
        ? entry.kind === 'voice'
          ? 'sam voice'
          : 'station ident'
        : entry.title,
    artist: sstv ? 'd7tun6 F M' : entry.artist || 'd7tun6',
    album: sstv ? 'slow scan television' : entry.album || '',
    coverUrl: sstv ? '' : entry.coverUrl || '',
    duration: entry.duration,
    isStationId: entry.isStationId ? true : undefined,
    isSstv: sstv ? true : undefined,
    trackKey: sstv ? 'sys:sstv:transmission' : placeholder ? entry.trackKey : undefined,
  }
}

function mapUpcoming(entries: RadioScheduleEntry[]) {
  return entries.slice(0, 5).map(mapUpcomingEntry)
}

function normalizedTitleKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function rawMatchesEntry(entry: RadioScheduleEntry, normalizedRaw: string): boolean {
  const titleKey = normalizedTitleKey(entry.title)
  const artistTitleKey = normalizedTitleKey(`${entry.artist} - ${entry.title}`)
  return (
    normalizedRaw === titleKey ||
    normalizedRaw === artistTitleKey ||
    normalizedRaw.endsWith(` - ${titleKey}`)
  )
}

function liveNowPlaying(source: IcecastSource, clientId: string, db: DatabaseSync | null) {
  const rawTitle = source.title || source.metadata?.title || ''
  if (!rawTitle) return null
  const artist = source.artist || source.metadata?.artist || ''
  const now = Date.now()

  const parsedStreamStarts = [source.stream_start_iso8601, source.stream_start]
    .map((value) => (value ? Date.parse(value) : NaN))
    .filter((value) => Number.isFinite(value))
  const streamStartMs = parsedStreamStarts.length > 0 ? parsedStreamStarts[0] : NaN
  if (Number.isFinite(streamStartMs)) {
    const streamKey = String(streamStartMs)
    if (streamKey !== liveStreamKey) {
      // A restarted stream always begins on a fresh cycle. Clear the tracked
      // airing so the first metadata observation resolves from entry 0; the
      // first real title transition then aligns the plan to the audio clock.
      liveStreamKey = streamKey
      liveTrackKey = null
      liveTrackListSignature = null
      liveScheduleEntryId = null
      liveTrackStartedAt = 0
      liveTrackDuration = 0
      lastMusicTrack = null
    }
  }

  // Icecast titles come from the annotate metadata we generated in the linear
  // playlist. Match the on-air title back to that exact planned entry so the
  // cover/album/duration and the next-up list come from the real schedule.
  const resolvedCatalog = findTrackByTitle(catalog, rawTitle.trim())
  const rawTitleCandidates = [rawTitle]
  if (!resolvedCatalog) {
    const parts = rawTitle.split(' - ')
    for (let i = 1; i < parts.length; i++) rawTitleCandidates.push(parts.slice(i).join(' - '))
  }
  const findEntry = (afterId: string | null): RadioScheduleEntry | null => {
    for (const candidate of rawTitleCandidates) {
      const hit = findScheduleEntryByTitle(candidate, now, afterId)
      if (hit) return hit
    }
    return null
  }

  const normalizedRaw = normalizedTitleKey(rawTitle)
  const list = (source.playlist?.trackList ?? []).filter(
    (entry): entry is IcecastTrackEntry => Boolean(entry),
  )
  const listSignature = list.length > 0 ? JSON.stringify(list) : null
  const lastEntry = list.length > 0 ? list[list.length - 1] : null
  const lastEntryTitle = normalizedTitleKey(lastEntry?.title || '')
  const lastEntryMatches = Boolean(
    lastEntryTitle &&
      (lastEntryTitle === normalizedRaw ||
        normalizedRaw.endsWith(lastEntryTitle) ||
        (resolvedCatalog && normalizedTitleKey(resolvedCatalog.title) === lastEntryTitle)),
  )

  const rawKey = `${artist}\u0000${rawTitle}`
  const hadPreviousObservation = liveTrackKey !== null
  const titleChanged = !hadPreviousObservation || rawKey !== liveTrackKey
  const previousEntry = findScheduleEntryById(liveScheduleEntryId)

  // A repeated title produces no metadata change, but Icecast appends it to
  // the history ring. Treat that shift as a new airing.
  const listAdvanced =
    !titleChanged &&
    liveTrackListSignature !== null &&
    listSignature !== null &&
    listSignature !== liveTrackListSignature &&
    lastEntryMatches

  // Same-title repeats (or a metadata ring that is empty) advance on the
  // aligned schedule boundary instead of waiting for an unchanged title.
  let plannedAdvance = false
  if (!titleChanged && previousEntry && now >= previousEntry.endAt) {
    const next = scheduleAfter(previousEntry, 1)[0] ?? null
    // Only advance on a same-title repeat when the next planned entry really
    // repeats the current title. A different-title transition waits for the
    // metadata change, so Icecast lag can never skip an entry mid-track.
    if (next && rawMatchesEntry(next, normalizedRaw)) plannedAdvance = true
  }

  let scheduleEntry: RadioScheduleEntry | null = null
  let entryChanged = false
  if (titleChanged) {
    if (previousEntry && rawMatchesEntry(previousEntry, normalizedRaw)) {
      // Metadata caught up with an entry the schedule already advanced to.
      scheduleEntry = previousEntry
    } else {
      scheduleEntry = findEntry(previousEntry?.id ?? liveScheduleEntryId) ?? findEntry(null)
      if (scheduleEntry) {
        // A metadata transition we observed marks the real start of this
        // entry on air. The very first snapshot after a restart may arrive
        // mid-track, so never align from it (that would misplace the whole
        // cycle by the track's elapsed time).
        if (hadPreviousObservation) {
          scheduleEntry = alignScheduleEntryStart(scheduleEntry.id, now) ?? scheduleEntry
        }
        entryChanged = scheduleEntry.id !== liveScheduleEntryId
      }
    }
  } else if (plannedAdvance && previousEntry) {
    scheduleEntry = scheduleAfter(previousEntry, 1)[0] ?? previousEntry
    entryChanged = scheduleEntry.id !== liveScheduleEntryId
  } else if (listAdvanced) {
    scheduleEntry = findEntry(liveScheduleEntryId) ?? findEntry(null)
    entryChanged = Boolean(scheduleEntry && scheduleEntry.id !== liveScheduleEntryId)
  } else {
    scheduleEntry = previousEntry ?? findEntry(null)
  }

  const isIdent =
    isIdentLikeTitle(rawTitle) ||
    Boolean(scheduleEntry?.isStationId) ||
    (!scheduleEntry && (normalizedRaw.includes('station ident') || normalizedRaw.includes('sam voice')))

  const resolved = resolvedCatalog
    ? { track: resolvedCatalog, title: resolvedCatalog.title }
    : resolveCatalogTrack(rawTitle)
  const played = resolved?.track ?? null
  const playedTitle = scheduleEntry && scheduleEntry.kind === 'track' ? scheduleEntry.title : resolved?.title || rawTitle
  const meta = played
  const bed = meta ? null : findBedByTitle(playedTitle)
  const duration = scheduleEntry?.duration || meta?.duration || bed?.duration || liveTrackDuration || 0

  liveTrackKey = rawKey
  if (listSignature !== null) liveTrackListSignature = listSignature
  if (scheduleEntry) {
    if (entryChanged) {
      liveScheduleEntryId = scheduleEntry.id
      liveTrackStartedAt = scheduleEntry.startAt
      liveTrackDuration = scheduleEntry.duration
    } else {
      // Keep progress anchored to the same airing across polls. If a plan
      // shift moved this entry, follow its new start time.
      liveTrackStartedAt = scheduleEntry.startAt
      liveTrackDuration = scheduleEntry.duration
    }
    if (entryChanged && !isIdent) {
      if (scheduleEntry.kind === 'track' && db) {
        recordPlay(db, scheduleEntry.trackKey, scheduleEntry.title, scheduleEntry.album)
      } else if (played && db) {
        recordPlay(db, played.trackKey, played.title, played.album)
      }
      lastMusicTrack = {
        title: scheduleEntry.title || meta?.title || bed?.title || playedTitle,
        artist: scheduleEntry.artist || meta?.artist || artist || 'd7tun6',
        album: scheduleEntry.album || meta?.album || (bed ? 'nocturne' : source.album || ''),
        coverUrl: scheduleEntry.coverUrl || meta?.coverUrl || '',
        year: scheduleEntry.year || meta?.year || '',
        trackKey: scheduleEntry.trackKey || meta?.trackKey || bed?.trackKey || '',
        genre: scheduleEntry.genre || meta?.genre || (bed ? 'ambient-drone' : source.genre || ''),
        duration,
        startedAt: scheduleEntry.startAt,
      }
    }
  } else if (titleChanged || liveTrackStartedAt === 0) {
    liveScheduleEntryId = null
    liveTrackStartedAt = now
    liveTrackDuration = duration
  }

  const elapsed = liveTrackStartedAt > 0 ? Math.max(0, (now - liveTrackStartedAt) / 1000) : 0
  const upcoming = mapUpcoming(scheduleAfter(scheduleEntry, 8))

  if (isIdent) {
    const entryTitle =
      scheduleEntry?.kind === 'sstv'
        ? 'sstv transmission'
        : scheduleEntry?.kind === 'voice'
          ? 'sam voice'
          : 'station ident'
    return {
      ok: true,
      isStationId: true,
      title: entryTitle,
      album: scheduleEntry?.kind === 'sstv' ? 'slow scan television' : '',
      artist: scheduleEntry?.kind === 'sstv' ? 'd7tun6 F M' : 'd7tun6 F M',
      coverUrl: '',
      year: '',
      trackKey: scheduleEntry?.trackKey || 'sys:jingle',
      genre: 'station-id',
      likes: 0,
      liked: false,
      duration,
      elapsed: duration > 0 ? Math.min(elapsed, duration) : elapsed,
      position: elapsed,
      startTimestamp: liveTrackStartedAt,
      source: 'live' as const,
      upcoming,
    }
  }

  if (scheduleEntry && scheduleEntry.bucket === 'placeholder') {
    return {
      ok: true,
      isStationId: false,
      title: scheduleEntry.title,
      album: '',
      artist: scheduleEntry.artist || 'd7tun6',
      coverUrl: '',
      year: '',
      trackKey: scheduleEntry.trackKey,
      genre: scheduleEntry.genre,
      likes: 0,
      liked: false,
      duration: scheduleEntry.duration,
      elapsed: scheduleEntry.duration > 0 ? Math.min(elapsed, scheduleEntry.duration) : elapsed,
      position: elapsed,
      startTimestamp: liveTrackStartedAt,
      source: 'live' as const,
      upcoming,
    }
  }

  const track = scheduleEntry?.kind === 'track'
    ? trackByKey.get(scheduleEntry.trackKey) || meta
    : meta
  const likes = track && db ? likeCounts(db).get(track.trackKey) || 0 : 0
  const liked = track && db ? isLikedBy(db, track.trackKey, clientId) : false

  return {
    ok: true,
    isStationId: false,
    title: scheduleEntry?.kind === 'track' ? scheduleEntry.title : meta?.title || bed?.title || playedTitle,
    album: scheduleEntry?.kind === 'track' ? scheduleEntry.album : meta?.album || (bed ? 'nocturne' : source.album || ''),
    artist: scheduleEntry?.kind === 'track' ? scheduleEntry.artist : meta?.artist || artist || 'd7tun6',
    coverUrl: scheduleEntry?.kind === 'track' ? scheduleEntry.coverUrl : meta?.coverUrl || '',
    year: scheduleEntry?.kind === 'track' ? scheduleEntry.year : meta?.year || '',
    trackKey: scheduleEntry?.kind === 'track' ? scheduleEntry.trackKey : meta?.trackKey || bed?.trackKey || '',
    genre: scheduleEntry?.kind === 'track' ? scheduleEntry.genre : meta?.genre || (bed ? 'ambient-drone' : source.genre || ''),
    likes,
    liked,
    duration,
    elapsed: duration > 0 ? Math.min(elapsed, duration) : elapsed,
    position: elapsed,
    startTimestamp: liveTrackStartedAt,
    source: 'live' as const,
    upcoming,
  }
}

const PUBLIC_ASSETS = new Set(['hour-collage.wav', 'silence.wav', 'standby.wav'])

export function createRadioRouter({ db }: { manifestPath?: string; db: DatabaseSync | null }) {
  const router = express.Router()

  void loadSchedule()
  // Track airplay continuously, not only when a listener asks for now-playing.
  // Without this the first request after an idle period restamps the current
  // track at elapsed 0, so the progress bar starts mid-song while the metadata
  // is already right. The poller keeps the air anchor within a second.
  void refreshCatalog().then(() => {
    startRadioScheduler(ROOT, db)
    const pollAirplay = () => {
      fetchIcecastSource()
        .then((source) => {
          if (source) liveNowPlaying(source, '__airplay_poller__', db)
        })
        .catch(() => {})
    }
    pollAirplay()
    setInterval(pollAirplay, 1_000).unref()
  })
  // Reflect admin edits / manifest changes without a server restart.
  setInterval(() => void refreshCatalog(), 5 * 60_000).unref()
  // Likes feed the next linear cycle without interrupting the current one.
  setInterval(() => {
    requestRadioRebuild(ROOT, db, { live: false })
  }, 30 * 60_000).unref()

  router.get('/state', async (_req, res) => {
    await loadSchedule()
    const source = await fetchIcecastSource()
    const liveTitle = source ? source.title || source.metadata?.title || null : null
    const liveArtist = source ? source.artist || source.metadata?.artist || null : null
    const genres = [...new Set(catalog.tracks.map((t) => t.genre).filter(Boolean))]
    const runtime = getRadioRuntimeState()
    const state: RadioState = {
      isLive: Boolean(source),
      listeners: Math.max(source?.listeners ?? 0, activeListeners.size),
      currentTrack: liveTitle ? (liveArtist ? `${liveArtist} - ${liveTitle}` : liveTitle) : null,
      streamUrl: '/api/radio/stream',
      schedule,
      trackCount: catalog.tracks.length,
      regeneratedAt: catalog.generatedAt,
      mode: runtime.mode,
      genres,
      analysed: catalog.analysed,
    }
    res.json({ ok: true, ...state, cycleId: runtime.active?.cycleId ?? null, cycleEndsAt: runtime.active?.endAt ?? null, rebuilding: runtime.rebuilding, placeholder: runtime.placeholderActive })
  })

  // Live ogg relay: /api/radio/stream -> loopback icecast /stream.ogg.
  router.get('/stream', async (req, res) => {
    const controller = new AbortController()
    req.on('close', () => controller.abort())
    try {
      const upstream = await fetch(`${ICECAST_URL}${RADIO_MOUNT}`, {
        signal: controller.signal,
        headers: { 'Icy-MetaData': '0' },
      })
      if (!upstream.ok || !upstream.body) {
        res.status(503).type('text/plain').send('Radio stream not available.')
        return
      }
      res.status(200)
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/ogg')
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders()

      const body = Readable.fromWeb(upstream.body as unknown as WebReadableStream)
      body.on('error', () => {
        controller.abort()
        res.destroy()
      })
      res.on('close', () => {
        controller.abort()
        body.destroy()
      })
      body.pipe(res)
    } catch {
      if (!res.headersSent) res.status(503).type('text/plain').send('Radio stream not available.')
      else res.destroy()
    }
  })

  // Dedicated slow-scan television stream. It is a separate Icecast mount so
  // the robot voices / card tones never interrupt ordinary radio listeners.
  router.get('/sstv', async (req, res) => {
    const controller = new AbortController()
    req.on('close', () => controller.abort())
    try {
      const upstream = await fetch(`${ICECAST_URL}${SSTV_MOUNT}`, {
        signal: controller.signal,
        headers: { 'Icy-MetaData': '0' },
      })
      if (!upstream.ok || !upstream.body) {
        res.status(503).type('text/plain').send('SSTV stream not available.')
        return
      }
      res.status(200)
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/ogg')
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
      res.setHeader('X-Accel-Buffering', 'no')
      res.flushHeaders()
      const body = Readable.fromWeb(upstream.body as unknown as WebReadableStream)
      body.on('error', () => {
        controller.abort()
        res.destroy()
      })
      res.on('close', () => {
        controller.abort()
        body.destroy()
      })
      body.pipe(res)
    } catch {
      if (!res.headersSent) res.status(503).type('text/plain').send('SSTV stream not available.')
      else res.destroy()
    }
  })

  // Latest SSTV card previews (day/night) for the radio UI and curious ears.
  router.get('/sstv/:mode/latest.:ext', (req, res) => {
    const mode = String(req.params.mode || '')
    const ext = String(req.params.ext || '')
    if ((mode !== 'day' && mode !== 'night') || !['jpg', 'png'].includes(ext)) {
      res.status(404).json({ error: 'Not found' })
      return
    }
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(RADIO_DIR, 'sstv', mode, `latest.${ext}`), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Not found' })
    })
  })

  // Liquidsoap fetches these directly; no-cache is essential because the
  // filenames are stable while their contents change.
  router.get('/playlist/:name.m3u8', async (req, res) => {
    const name = String(req.params.name || '')
    if (!PLAYABLE_PLAYLISTS.has(name)) {
      res.status(404).json({ error: 'Unknown playlist' })
      return
    }
    try {
      const raw = await readFile(path.join(PLAYLIST_DIR, `${name}.m3u8`), 'utf8')
      res.setHeader('Content-Type', 'audio/x-mpegurl; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
      res.send(raw)
    } catch {
      res.status(404).json({ error: 'Playlist not generated yet' })
    }
  })

  router.get('/asset/:name', (req, res) => {
    const name = String(req.params.name || '')
    if (!PUBLIC_ASSETS.has(name)) {
      res.status(404).json({ error: 'Unknown asset' })
      return
    }
    res.setHeader('Cache-Control', 'no-cache')
    const assetPath = name === 'standby.wav' ? path.join(RADIO_DIR, name) : path.join(RADIO_DIR, 'jingles', name)
    res.sendFile(assetPath, (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: 'Asset not found' })
    })
  })

  router.post('/listeners', (req, res) => {
    const delta = typeof req.body?.delta === 'number' ? req.body.delta : 0
    const id = typeof req.body?.id === 'string' && req.body.id.length < 128 ? req.body.id : getClientIp(req)
    if (delta > 0) activeListeners.set(id, Date.now())
    else if (delta < 0) activeListeners.delete(id)
    res.json({ ok: true, listeners: activeListeners.size })
  })

  router.get('/now-playing', async (req, res) => {
    const source = await fetchIcecastSource()
    const live = source ? liveNowPlaying(source, getClientId(req), db) : null
    res.json(live ?? { ok: false })
  })

  router.post('/like', enforceSameOrigin, (req, res) => {
    if (!db) return res.status(503).json({ error: 'Stats unavailable' })
    const trackKey = typeof req.body?.trackKey === 'string' ? req.body.trackKey : ''
    const clientId = typeof req.body?.clientId === 'string' && req.body.clientId.length < 128
      ? req.body.clientId
      : getClientId(req)
    const track = trackByKey.get(trackKey)
    if (!track) return res.status(404).json({ error: 'Unknown track' })
    try {
      const result = toggleTrackLike(db, trackKey, clientId, track.title, track.album)
      return res.json({ ok: true, ...result })
    } catch (err) {
      console.error('radio: like failed', err)
      return res.status(500).json({ error: 'Unable to save like' })
    }
  })

  router.get('/tracks', (_req, res) => {
    res.json({ ok: true, tracks: catalog.tracks.map((t) => t.title) })
  })

  router.get('/broadcast', async (_req, res) => {
    const source = await fetchIcecastSource()
    const entry = findScheduleEntryByTitle(source?.title || '', Date.now(), liveScheduleEntryId)
    res.json({
      ok: true,
      mode: getRadioRuntimeState().mode,
      title: source?.title || null,
      duration: entry?.duration || findTrackByTitle(catalog, source?.title || '')?.duration || 0,
    })
  })

  router.get('/segments/:segment', (_req, res) => res.status(404).json({ error: 'HLS retired; use /stream' }))

  return router
}

