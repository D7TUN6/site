import type { DatabaseSync } from 'node:sqlite'

/**
 * SAM reads a bare "FM" as one word. Keep the stored/displayed wording as
 * "F M" (and let the synth layer add a pause between the letters).
 */
export function normalizeRadioSpeechText(text: string): string {
  return text.replace(/(^|[^a-z0-9])fm(?![a-z0-9])/gi, (_match, prefix: string) => `${prefix}F M`)
}

export type RadioJingle = {
  id: number
  slug: string
  text: string
  enabled: boolean
  variant: string
  speed: number
  pitch: number
  throat: number
  mouth: number
  fileName: string
  createdAt: number
  updatedAt: number
}

const DEFAULT_JINGLES: Array<Omit<RadioJingle, 'id' | 'createdAt' | 'updatedAt' | 'enabled'> & { enabled?: boolean }> = [
  {
    slug: 'station-id',
    text: 'd7tun6 F M. electronic intelligence.',
    variant: 'cassette',
    speed: 72,
    pitch: 64,
    throat: 128,
    mouth: 128,
    fileName: 'station-id.wav',
  },
  {
    slug: 'data-stream',
    text: 'transferring data stream. you are locked to d7tun6 F M.',
    variant: 'radio',
    speed: 70,
    pitch: 62,
    throat: 132,
    mouth: 126,
    fileName: 'data-stream.wav',
  },
  {
    slug: 'automated-segment',
    text: 'automated broadcast segment. frequency active.',
    variant: 'vocoder',
    speed: 74,
    pitch: 60,
    throat: 120,
    mouth: 132,
    fileName: 'automated-segment.wav',
  },
  {
    slug: 'system-error',
    text: 'system error detected. welcome to d7tun6 F M.',
    variant: 'cassette',
    speed: 68,
    pitch: 66,
    throat: 118,
    mouth: 140,
    fileName: 'system-error.wav',
  },
  {
    slug: 'end-of-line',
    text: 'end of line. d7tun6 F M station.',
    variant: 'clean',
    speed: 66,
    pitch: 60,
    throat: 140,
    mouth: 120,
    fileName: 'end-of-line.wav',
  },
  {
    slug: 'commodore-voice',
    text: 'commodore sixty four voice online. all is d7tun6.',
    variant: 'clean',
    speed: 76,
    pitch: 64,
    throat: 126,
    mouth: 132,
    fileName: 'commodore-voice.wav',
  },
  {
    slug: 'day-rotation',
    text: 'day rotation active. all tracks online.',
    variant: 'radio',
    speed: 74,
    pitch: 60,
    throat: 126,
    mouth: 132,
    fileName: 'day-rotation.wav',
  },
  {
    slug: 'night-transmission',
    text: 'night transmission active. slow signals from the dark.',
    variant: 'vocoder',
    speed: 64,
    pitch: 58,
    throat: 126,
    mouth: 132,
    fileName: 'night-transmission.wav',
  },
  {
    slug: 'rebuilding',
    text: 'rebuilding transmission. standby for new tracks.',
    variant: 'radio',
    speed: 70,
    pitch: 62,
    throat: 126,
    mouth: 132,
    fileName: 'rebuilding.wav',
  },
  {
    slug: 'signal-restored',
    text: 'signal restored. d7tun6 F M broadcasting live.',
    variant: 'cassette',
    speed: 72,
    pitch: 64,
    throat: 126,
    mouth: 132,
    fileName: 'signal-restored.wav',
  },
  {
    slug: 'slow-scan',
    text: 'slow scan television transmission starting. three repeats.',
    variant: 'radio',
    speed: 70,
    pitch: 62,
    throat: 126,
    mouth: 132,
    fileName: 'slow-scan.wav',
  },
  {
    slug: 'frequency-locked',
    text: 'frequency locked. electronic intelligence from d7tun6.',
    variant: 'vocoder',
    speed: 72,
    pitch: 62,
    throat: 126,
    mouth: 132,
    fileName: 'frequency-locked.wav',
  },
  {
    slug: 'listen-now',
    text: 'you are listening to d7tun6 F M. tracks between signals.',
    variant: 'cassette',
    speed: 73,
    pitch: 64,
    throat: 128,
    mouth: 130,
    fileName: 'listen-now.wav',
  },
]

export function initRadioStats(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS radio_jingles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      text TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      variant TEXT NOT NULL DEFAULT 'cassette',
      speed INTEGER NOT NULL DEFAULT 72,
      pitch INTEGER NOT NULL DEFAULT 64,
      throat INTEGER NOT NULL DEFAULT 128,
      mouth INTEGER NOT NULL DEFAULT 128,
      file_name TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS radio_track_likes (
      track_key TEXT NOT NULL,
      client_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (track_key, client_id)
    );
    CREATE INDEX IF NOT EXISTS radio_track_likes_track_idx ON radio_track_likes(track_key);

    CREATE TABLE IF NOT EXISTS radio_track_stats (
      track_key TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      album TEXT NOT NULL DEFAULT '',
      plays INTEGER NOT NULL DEFAULT 0,
      likes INTEGER NOT NULL DEFAULT 0,
      last_played_at INTEGER
    );
  `)

  const insert = db.prepare(`
    INSERT INTO radio_jingles (slug, text, enabled, variant, speed, pitch, throat, mouth, file_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO NOTHING
  `)
  const now = Date.now()
  for (const jingle of DEFAULT_JINGLES) {
    insert.run(
      jingle.slug,
      normalizeRadioSpeechText(jingle.text),
      jingle.enabled === false ? 0 : 1,
      jingle.variant,
      jingle.speed,
      jingle.pitch,
      jingle.throat,
      jingle.mouth,
      jingle.fileName,
      now,
      now,
    )
  }
  // Existing installs may still hold "FM" wording written before SAM-safe
  // normalization. Rewrite it and bump updated_at so the WAV is regenerated.
  const migrate = db.prepare('UPDATE radio_jingles SET text = ?, updated_at = ? WHERE id = ?')
  for (const jingle of listJingles(db)) {
    const normalized = normalizeRadioSpeechText(jingle.text)
    if (normalized !== jingle.text) migrate.run(normalized, Date.now(), jingle.id)
  }
}

type JingleRow = {
  id: number
  slug: string
  text: string
  enabled: number
  variant: string
  speed: number
  pitch: number
  throat: number
  mouth: number
  file_name: string
  created_at: number
  updated_at: number
}

function toJingle(row: JingleRow): RadioJingle {
  return {
    id: row.id,
    slug: row.slug,
    text: row.text,
    enabled: row.enabled === 1,
    variant: row.variant,
    speed: row.speed,
    pitch: row.pitch,
    throat: row.throat,
    mouth: row.mouth,
    fileName: row.file_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listJingles(db: DatabaseSync): RadioJingle[] {
  const rows = db.prepare('SELECT * FROM radio_jingles ORDER BY id ASC').all() as unknown as JingleRow[]
  return rows.map(toJingle)
}

export function getJingle(db: DatabaseSync, id: number): RadioJingle | null {
  const row = db.prepare('SELECT * FROM radio_jingles WHERE id = ?').get(id) as unknown as JingleRow | undefined
  return row ? toJingle(row) : null
}

type JingleInput = {
  text: string
  slug?: string
  variant?: string
  speed?: number
  pitch?: number
  throat?: number
  mouth?: number
  enabled?: boolean
}

function slugifyJingle(text: string): string {
  const dashed = text.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  let start = 0
  while (start < dashed.length && dashed[start] === '-') start++
  let end = dashed.length
  while (end > start && dashed[end - 1] === '-') end--
  const base = dashed.slice(start, end).slice(0, 40)
  return base || 'jingle'
}

export function createJingle(db: DatabaseSync, input: JingleInput): RadioJingle {
  const now = Date.now()
  const slugBase = (input.slug || slugifyJingle(input.text)).replace(/[^a-z0-9-]/g, '').slice(0, 48) || 'jingle'
  let slug = slugBase
  let n = 2
  while (db.prepare('SELECT 1 FROM radio_jingles WHERE slug = ?').get(slug)) {
    slug = `${slugBase}-${n++}`
  }
  const info = db.prepare(`
    INSERT INTO radio_jingles (slug, text, enabled, variant, speed, pitch, throat, mouth, file_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    slug,
    normalizeRadioSpeechText(input.text.trim()),
    input.enabled === false ? 0 : 1,
    input.variant || 'cassette',
    clampInt(input.speed, 40, 110, 72),
    clampInt(input.pitch, 20, 100, 64),
    clampInt(input.throat, 80, 180, 128),
    clampInt(input.mouth, 80, 180, 128),
    `${slug}.wav`,
    now,
    now,
  )
  return getJingle(db, Number(info.lastInsertRowid))!
}

export function updateJingle(db: DatabaseSync, id: number, input: Partial<JingleInput>): RadioJingle | null {
  const current = getJingle(db, id)
  if (!current) return null
  const next = {
    text: typeof input.text === 'string' && input.text.trim() ? normalizeRadioSpeechText(input.text.trim()) : current.text,
    variant: input.variant || current.variant,
    speed: clampInt(input.speed, 40, 110, current.speed),
    pitch: clampInt(input.pitch, 20, 100, current.pitch),
    throat: clampInt(input.throat, 80, 180, current.throat),
    mouth: clampInt(input.mouth, 80, 180, current.mouth),
    enabled: input.enabled === undefined ? current.enabled : input.enabled,
  }
  db.prepare(`
    UPDATE radio_jingles
    SET text = ?, variant = ?, speed = ?, pitch = ?, throat = ?, mouth = ?, enabled = ?, updated_at = ?
    WHERE id = ?
  `).run(
    next.text,
    next.variant,
    next.speed,
    next.pitch,
    next.throat,
    next.mouth,
    next.enabled ? 1 : 0,
    Date.now(),
    id,
  )
  return getJingle(db, id)
}

export function deleteJingle(db: DatabaseSync, id: number): boolean {
  const info = db.prepare('DELETE FROM radio_jingles WHERE id = ?').run(id)
  return Number(info.changes) > 0
}

export function likeCounts(db: DatabaseSync): Map<string, number> {
  const rows = db.prepare('SELECT track_key, COUNT(*) AS n FROM radio_track_likes GROUP BY track_key').all() as unknown as Array<{ track_key: string; n: number }>
  return new Map(rows.map((r) => [r.track_key, Number(r.n)]))
}

export function isLikedBy(db: DatabaseSync, trackKey: string, clientId: string): boolean {
  return Boolean(db.prepare('SELECT 1 FROM radio_track_likes WHERE track_key = ? AND client_id = ?').get(trackKey, clientId))
}

export function toggleTrackLike(db: DatabaseSync, trackKey: string, clientId: string, title: string, album: string): { liked: boolean; likes: number } {
  const existing = db.prepare('SELECT 1 FROM radio_track_likes WHERE track_key = ? AND client_id = ?').get(trackKey, clientId)
  if (existing) {
    db.prepare('DELETE FROM radio_track_likes WHERE track_key = ? AND client_id = ?').run(trackKey, clientId)
  } else {
    db.prepare('INSERT INTO radio_track_likes (track_key, client_id, created_at) VALUES (?, ?, ?)').run(trackKey, clientId, Date.now())
  }
  const likes = Number((db.prepare('SELECT COUNT(*) AS n FROM radio_track_likes WHERE track_key = ?').get(trackKey) as { n: number }).n)
  db.prepare(`
    INSERT INTO radio_track_stats (track_key, title, album, plays, likes, last_played_at)
    VALUES (?, ?, ?, 0, ?, NULL)
    ON CONFLICT(track_key) DO UPDATE SET likes = excluded.likes, title = excluded.title, album = excluded.album
  `).run(trackKey, title, album, likes)
  return { liked: !existing, likes }
}

export function recordPlay(db: DatabaseSync, trackKey: string, title: string, album: string): void {
  if (!trackKey || trackKey.startsWith('sys:')) return
  db.prepare(`
    INSERT INTO radio_track_stats (track_key, title, album, plays, likes, last_played_at)
    VALUES (?, ?, ?, 1, 0, ?)
    ON CONFLICT(track_key) DO UPDATE SET
      plays = plays + 1,
      title = excluded.title,
      album = excluded.album,
      last_played_at = excluded.last_played_at
  `).run(trackKey, title, album, Date.now())
}

type TrackStat = { trackKey: string; title: string; album: string; plays: number; likes: number; lastPlayedAt: number | null }

export function topTrackStats(db: DatabaseSync, limit = 25): TrackStat[] {
  const rows = db.prepare(`
    SELECT track_key, title, album, plays, likes, last_played_at
    FROM radio_track_stats
    ORDER BY likes DESC, plays DESC
    LIMIT ?
  `).all(limit) as unknown as Array<{ track_key: string; title: string; album: string; plays: number; likes: number; last_played_at: number | null }>
  return rows.map((r) => ({
    trackKey: r.track_key,
    title: r.title,
    album: r.album,
    plays: Number(r.plays),
    likes: Number(r.likes),
    lastPlayedAt: r.last_played_at,
  }))
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}
