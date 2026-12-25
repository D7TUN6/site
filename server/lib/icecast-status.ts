export type IcecastTrackEntry = {
  title?: string
  creator?: string
  album?: string
  trackNum?: number
}

export type IcecastSource = {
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
  listenurl?: string
}

export type IcecastStatus = {
  icestats?: {
    source?: IcecastSource | IcecastSource[]
  }
}

/**
 * Icecast's status-json.xsl formats XSL numbers like 1.0 as `1.`, which is
 * invalid JSON. Bun's strict JSON.parse throws on it and the whole radio
 * metadata path silently dies. Normalise bare trailing dots in numeric values
 * (never inside strings) before parsing.
 */
export function parseIcecastStatus(raw: string): IcecastStatus {
  const normalized = raw.replace(/(:\s*-?\d+)\.(?=\s*[,}\]])/g, '$1.0')
  return JSON.parse(normalized) as IcecastStatus
}

function mountPath(item: IcecastSource): string {
  return (item.listenurl || '').replace(/^[a-z]+:\/\/[^/]+/i, '')
}

/** Pick the music mount, never the separate SSTV mount or an arbitrary source. */
export function pickRadioSource(
  status: IcecastStatus,
  radioMount: string,
  sstvMount: string,
): IcecastSource | null {
  const src = status.icestats?.source
  if (!src) return null
  const sources = Array.isArray(src) ? src : [src]
  return (
    sources.find((item) => mountPath(item) === radioMount) ??
    sources.find((item) => mountPath(item) && mountPath(item) !== sstvMount) ??
    null
  )
}
