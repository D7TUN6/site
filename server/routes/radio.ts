import { readFile } from 'node:fs/promises'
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
  type RadioTrack,
} from '../lib/radio-programming.js'
import { isLikedBy, likeCounts, listJingles, recordPlay, toggleTrackLike } from '../lib/radio-stats.js'

const ROOT = process.cwd()
const RADIO_DIR = path.join(ROOT, 'public', 'media', 'radio')
const PLAYLIST_DIR = path.join(RADIO_DIR, 'playlists')

// Live Icecast source. The browser plays the same-origin /api/radio/stream
// URL; this process relays loopback ogg so no CORS or public icecast port is
// needed.
const ICECAST_URL = (process.env.RADIO_ICECAST_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '')
const RADIO_MOUNT = process.env.RADIO_MOUNT || '/stream.ogg'
const ICECAST_STATUS_URL = process.env.RADIO_ICECAST_STATUS_URL || `${ICECAST_URL}/status-json.xsl`

const PLAYABLE_PLAYLISTS = new Set(['heavy_rotation', 'deep_cuts', 'jingles', 'field_recordings', 'hour_collage'])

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
    if (Array.isArray(src)) return src.find((item) => item?.title || item?.listeners !== undefined) ?? src[0] ?? null
    return src ?? null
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

export type TimelineEntry = {
  title: string
  album: string
  artist: string
  coverUrl: string
  duration: number
  startOffset: number
}

let schedule: RadioScheduleSlot[] = []
let catalog: RadioCatalog = { tracks: [], rejected: [], heavy: [], deep: [], night: [], generatedAt: null, analysed: 0 }
let trackByKey = new Map<string, RadioTrack>()

// Icecast reports the current title but not when the track started; remember
// the first time we observed each title to derive an elapsed time. The same
// transition is what records a play exactly once.
let liveTrackKey: string | null = null
let liveTrackStartedAt = 0
let liveTrackDuration = 0
// Icecast keeps the last N airings (current last). A same-title re-airing
// leaves `title` unchanged but still shifts this ring, which is how repeated
// tracks get a fresh boundary instead of an ever-clamped elapsed time.
let liveTrackListSignature: string | null = null
const REPEAT_GRACE_SECONDS = 1.5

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

export function isIdentLikeTitle(rawTitle: string): boolean {
  const needle = rawTitle.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!needle) return false
  return (
    needle.includes('[sys_id') ||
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

// Liquidsoap rotates one ident per four music tracks by day and one per
// seven at night. Track how many music tracks have aired since the last
// ident so the limited "next up" preview can include it when it is due.
let musicSinceJingle = 0
let jinglesEnabled = false
let jinglesCheckedAt = 0

function hasEnabledJingles(db: DatabaseSync | null): boolean {
  if (!db) return false
  const now = Date.now()
  if (now - jinglesCheckedAt > 30_000) {
    jinglesEnabled = listJingles(db).some((jingle) => jingle.enabled)
    jinglesCheckedAt = now
  }
  return jinglesEnabled
}

function upcomingTracks(title: string, count = 5, withJingles = false, night = false) {
  const pool = night && catalog.night.length > 0
    ? catalog.night
    : catalog.heavy.length > 0
      ? catalog.heavy
      : catalog.tracks
  if (pool.length === 0) return []

  const start = pool.findIndex((t) => t.title.trim().toLowerCase() === title.trim().toLowerCase())
  const base = start >= 0 ? start : -1
  const music: Array<{ title: string; artist: string; album: string; coverUrl: string; duration: number; isStationId?: boolean }> = []
  for (let i = 1; i <= count && i < pool.length; i++) {
    const t = pool[(base + i) % pool.length]
    if (!t) continue
    music.push({ title: t.title, artist: t.artist, album: t.album, coverUrl: t.coverUrl, duration: t.duration })
  }
  if (!withJingles) return music

  const cadence = night ? 7 : 4
  const insertAt = Math.max(0, cadence - musicSinceJingle)
  if (insertAt >= count) return music
  const out = music.slice(0, Math.max(0, count - 1))
  out.splice(Math.min(insertAt, out.length), 0, {
    title: '[sys_id // 04]',
    artist: 'd7tun6 fm',
    album: '',
    coverUrl: '',
    duration: 4,
    isStationId: true,
  })
  return out.slice(0, count)
}

function liveNowPlaying(source: IcecastSource, clientId: string, db: DatabaseSync | null) {
  const rawTitle = source.title || source.metadata?.title || ''
  if (!rawTitle) return null
  const artist = source.artist || source.metadata?.artist || ''
  const isStationId = isIdentLikeTitle(rawTitle)

  // Icecast sometimes reports the song as one "artist - title" string and
  // sometimes only the title; match either against the catalog, and fall back
  // to the suffix after the last " - ".
  const resolved = isStationId ? null : resolveCatalogTrack(rawTitle)
  const played = resolved?.track ?? null
  const playedTitle = resolved?.title || rawTitle

  const meta = played
  const bed = meta ? null : findBedByTitle(playedTitle)
  const duration = meta?.duration || 0

  const list = (source.playlist?.trackList ?? []).filter(
    (entry): entry is IcecastTrackEntry => Boolean(entry),
  )
  const listSignature = list.length > 0 ? JSON.stringify(list) : null
  const lastEntry = list.length > 0 ? list[list.length - 1] : null
  const lastEntryMatches = Boolean(
    lastEntry &&
      (lastEntry.title === playedTitle ||
        (lastEntry.title && playedTitle.endsWith(lastEntry.title))),
  )

  const key = `${artist}\u0000${playedTitle}`
  const titleChanged = key !== liveTrackKey
  const now = Date.now()
  // A repeated title produces no metadata change, but Icecast appends it to
  // the history ring. Treat that shift as a new airing.
  const listAdvanced =
    !titleChanged &&
    liveTrackListSignature !== null &&
    listSignature !== null &&
    listSignature !== liveTrackListSignature &&
    lastEntryMatches
  // Last resort when the whole ring is the same title: the file has clearly
  // outlived its catalog duration, so a new airing must have started.
  const durationExpired =
    !titleChanged &&
    !listAdvanced &&
    liveTrackDuration > 0 &&
    now - liveTrackStartedAt > (liveTrackDuration + REPEAT_GRACE_SECONDS) * 1000
  const boundary = titleChanged || listAdvanced || durationExpired

  if (boundary) {
    liveTrackKey = key
    liveTrackStartedAt = now
    liveTrackDuration = duration
    if (played && db) recordPlay(db, played.trackKey, played.title, played.album)
    if (isStationId) musicSinceJingle = 0
    else if (meta || bed) musicSinceJingle = Math.min(12, musicSinceJingle + 1)
    if (!isStationId) {
      lastMusicTrack = {
        title: meta?.title || bed?.title || playedTitle,
        artist: meta?.artist || artist || 'd7tun6',
        album: meta?.album || (bed ? 'nocturne' : source.album || ''),
        coverUrl: meta?.coverUrl || '',
        year: meta?.year || '',
        trackKey: meta?.trackKey || bed?.trackKey || '',
        genre: meta?.genre || (bed ? 'ambient-drone' : source.genre || ''),
        duration,
        startedAt: now,
      }
    }
  }
  if (listSignature !== null) liveTrackListSignature = listSignature

  const elapsed = liveTrackStartedAt > 0 ? (now - liveTrackStartedAt) / 1000 : 0

  // Station idents deliberately carry no track metadata. Keep the previous
  // music track sticky through jingles so now-playing does not flicker.
  if (isStationId) {
    if (lastMusicTrack) {
      const sticky = lastMusicTrack
      const stickyElapsed = sticky.startedAt > 0 ? (now - sticky.startedAt) / 1000 : 0
      const stickyLikes = db && sticky.trackKey ? likeCounts(db).get(sticky.trackKey) || 0 : 0
      const stickyLiked = db && sticky.trackKey ? isLikedBy(db, sticky.trackKey, clientId) : false
      return {
        ok: true,
        isStationId: false,
        title: sticky.title,
        album: sticky.album,
        artist: sticky.artist,
        coverUrl: sticky.coverUrl,
        year: sticky.year,
        trackKey: sticky.trackKey,
        genre: sticky.genre,
        likes: stickyLikes,
        liked: stickyLiked,
        duration: sticky.duration,
        elapsed: sticky.duration > 0 ? Math.min(stickyElapsed, sticky.duration) : stickyElapsed,
        position: stickyElapsed,
        startTimestamp: sticky.startedAt,
        source: 'live' as const,
        upcoming: upcomingTracks(sticky.title, 5, hasEnabledJingles(db), localHour() < 6),
      }
    }
    return {
      ok: true,
      isStationId: true,
      title: 'station ident',
      album: '',
      artist: artist || 'd7tun6 fm',
      coverUrl: '',
      year: '',
      trackKey: 'sys:jingle',
      genre: 'station-id',
      likes: 0,
      liked: false,
      duration: 0,
      elapsed,
      position: elapsed,
      startTimestamp: liveTrackStartedAt,
      source: 'live' as const,
      upcoming: upcomingTracks(playedTitle, 5, hasEnabledJingles(db), localHour() < 6),
    }
  }

  const likes = meta && db ? likeCounts(db).get(meta.trackKey) || 0 : 0
  const liked = meta && db ? isLikedBy(db, meta.trackKey, clientId) : false

  return {
    ok: true,
    isStationId: false,
    title: meta?.title || bed?.title || playedTitle,
    album: meta?.album || (bed ? 'nocturne' : source.album || ''),
    artist: meta?.artist || artist || 'd7tun6',
    coverUrl: meta?.coverUrl || '',
    year: meta?.year || '',
    trackKey: meta?.trackKey || bed?.trackKey || '',
    genre: meta?.genre || (bed ? 'ambient-drone' : source.genre || ''),
    likes,
    liked,
    duration,
    elapsed: duration > 0 ? Math.min(elapsed, duration) : elapsed,
    position: elapsed,
    startTimestamp: liveTrackStartedAt,
    source: 'live' as const,
    upcoming: upcomingTracks(playedTitle, 5, hasEnabledJingles(db), localHour() < 6),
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
  // Keep the weighted playlists reasonably fresh without restarting airplay
  // every few minutes; likes are applied on the next natural rebuild.
  setInterval(() => {
    buildRadioPlaylists(ROOT, db).catch((err) => console.error('radio: playlist refresh failed', err))
  }, 30 * 60_000).unref()

  router.get('/state', async (_req, res) => {
    await loadSchedule()
    const source = await fetchIcecastSource()
    const liveTitle = source ? source.title || source.metadata?.title || null : null
    const liveArtist = source ? source.artist || source.metadata?.artist || null : null
    const genres = [...new Set(catalog.tracks.map((t) => t.genre).filter(Boolean))]
    const state: RadioState = {
      isLive: Boolean(source),
      listeners: Math.max(source?.listeners ?? 0, activeListeners.size),
      currentTrack: liveTitle ? (liveArtist ? `${liveArtist} - ${liveTitle}` : liveTitle) : null,
      streamUrl: '/api/radio/stream',
      schedule,
      trackCount: catalog.tracks.length,
      regeneratedAt: catalog.generatedAt,
      mode: localHour() >= 0 && localHour() < 6 ? 'night' : 'day',
      genres,
      analysed: catalog.analysed,
    }
    res.json({ ok: true, ...state })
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

      const body = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream)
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
    res.json({
      ok: true,
      mode: localHour() >= 0 && localHour() < 6 ? 'night' : 'day',
      title: source?.title || null,
      duration: findTrackByTitle(catalog, source?.title || '')?.duration || 0,
    })
  })

  router.get('/segments/:segment', (_req, res) => res.status(404).json({ error: 'HLS retired; use /stream' }))

  return router
}

// Compatibility exports kept for the server bootstrap and old admin links.
export async function loadTimeline(): Promise<void> {}
export async function isStreamStale(_manifestPath: string): Promise<boolean> { return false }
export async function isSafeToRegenerate(): Promise<boolean> { return true }
export async function regenerateRadioStream(_manifestPath: string): Promise<void> {
  await buildRadioPlaylists(ROOT, null)
}
export function startPeriodicRegeneration(_manifestPath: string): void {}
