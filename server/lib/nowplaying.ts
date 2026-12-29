import { createHmac } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * Realtime "what I'm listening to now" state, fed by the desktop MPRIS agent
 * (and optional semi-manual mobile ingest). Nothing here is inferred from the
 * site's own player: only verified external scrobbles are published.
 */
export type NowListeningState = {
  playing: boolean
  title: string
  artist: string
  album?: string
  source: string
  status: 'playing' | 'paused'
  lengthMs?: number | null
  positionMs?: number | null
  tsMs: number
  confidence?: number
  verified?: boolean
  coverUrl?: string | null
}

// A stale heartbeat means the player/app closed. Mobile shortcuts do not run
// in the background, so their entry expires faster than a live desktop agent.
const TTL_MS: Record<string, number> = {
  'foobar-mobile': 90_000,
}
const DEFAULT_TTL_MS = 90_000

const COVER_DIR = path.join('public', 'media', 'nowplaying')
const MAX_COVER_BYTES = 256 * 1024

let current: NowListeningState | null = null

export function nowListeningTtlMs(source: string): number {
  return TTL_MS[source] ?? DEFAULT_TTL_MS
}

export function getNowListening(now = Date.now()): { ok: true; state: NowListeningState | null; stale: boolean } {
  if (!current) return { ok: true, state: null, stale: false }
  const age = now - current.tsMs
  if (age < -5_000 || age > nowListeningTtlMs(current.source)) {
    return { ok: true, state: null, stale: true }
  }
  return { ok: true, state: current, stale: false }
}

function safeText(value: unknown, max = 220): string {
  return typeof value === 'string' ? value.replace(/[\r\n\t]/g, ' ').trim().slice(0, max) : ''
}

function safeNumber(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}

export type NowListeningIngest = {
  title?: unknown
  artist?: unknown
  album?: unknown
  source?: unknown
  status?: unknown
  length_ms?: unknown
  position_ms?: unknown
  ts_ms?: unknown
  confidence?: unknown
  verified?: unknown
  cover_url?: unknown
  cover_data?: unknown
}

async function saveCover(dataUri: string): Promise<string | null> {
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUri.trim())
  if (!match) return null
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  if (buf.length === 0 || buf.length > MAX_COVER_BYTES) return null
  await mkdir(COVER_DIR, { recursive: true })
  const ext = match[1] === 'png' ? 'png' : match[1] === 'webp' ? 'webp' : 'jpg'
  const file = path.join(COVER_DIR, `cover.${ext}`)
  const tmp = `${file}.tmp-${process.pid}`
  await writeFile(tmp, buf)
  await rename(tmp, file)
  return `/media/nowplaying/cover.${ext}`
}

export async function ingestNowListening(input: NowListeningIngest): Promise<NowListeningState | null> {
  const title = safeText(input.title)
  if (!title) {
    // An explicit idle/stop report clears the module immediately.
    current = null
    await removeCover().catch(() => {})
    return null
  }
  const source = safeText(input.source, 64) || 'mpris'
  const status = input.status === 'paused' ? 'paused' : 'playing'
  const now = Date.now()
  // Stamp with the server receipt clock. The desktop agent sends its own
  // wall clock in ts_ms, which may be skewed by seconds; the client needs a
  // timestamp in the same clock domain as serverTsMs to extrapolate smoothly.
  const tsMs = now
  // Only serve covers written by this endpoint, never a third-party URL.
  const ownCover = safeText(input.cover_url, 400)
  let coverUrl = ownCover && /^\/media\/nowplaying\/cover\.(jpg|png|webp)(\?ts=\d+)?$/.test(ownCover)
    ? ownCover
    : null
  if (typeof input.cover_data === 'string' && input.cover_data.trim()) {
    const saved = await saveCover(input.cover_data).catch(() => null)
    if (saved) coverUrl = saved
  }
  current = {
    playing: status === 'playing',
    title,
    artist: safeText(input.artist) || 'unknown artist',
    album: safeText(input.album) || undefined,
    source,
    status,
    lengthMs: safeNumber(input.length_ms),
    positionMs: safeNumber(input.position_ms),
    tsMs,
    confidence: typeof input.confidence === 'number' && Number.isFinite(input.confidence)
      ? Math.max(0, Math.min(100, Math.round(input.confidence)))
      : undefined,
    verified: input.verified === true,
    coverUrl,
  }
  return current
}

async function removeCover(): Promise<void> {
  const { rm } = await import('node:fs/promises')
  for (const ext of ['jpg', 'png', 'webp']) {
    await rm(path.join(COVER_DIR, `cover.${ext}`), { force: true })
  }
}

export function nowListeningIngestToken(): string {
  const explicit = String(process.env.NOWPLAYING_INGEST_TOKEN || '').trim()
  if (explicit) return explicit
  // The explicit secret is not present in older sops generations. Deriving
  // from the long-lived APP_SECRET keeps the desktop agent authenticated
  // across server reboots until the next NixOS rebuild ships the new secret.
  const appSecret = String(process.env.APP_SECRET || '').trim()
  if (!appSecret) return ''
  return createHmac('sha256', appSecret).update('d7tun6-nowplaying-ingest').digest('hex')
}

export async function loadSavedCover(): Promise<{ buffer: Buffer; mime: string } | null> {
  for (const [ext, mime] of [['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']] as const) {
    const file = path.join(COVER_DIR, `cover.${ext}`)
    try {
      const buffer = await readFile(file)
      return { buffer, mime }
    } catch {
      /* try next */
    }
  }
  return null
}
