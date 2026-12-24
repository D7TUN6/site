/**
 * Radio "heard clock".
 *
 * The listener hears the live Ogg stream behind the air metadata: the browser
 * keeps a decoded buffer of a few seconds, so the server's startTimestamp /
 * elapsed describes the encoder, not the speaker. Every track transition
 * happens on the linear schedule boundary (no overlapping crossfade), but the
 * announcement still reaches the client before the ear has played through the
 * decoded buffer lead. Waiting for the element to reach that file duration
 * without accounting for the lead leaves the title and bar behind what is
 * being heard.
 *
 * This clock keeps the track the *ear* is in:
 *
 *   - The server announcement says which track the air is on and when it was
 *     first observed on air.
 *   - The shared <audio> element's currentTime is the real-time clock of the
 *     decoded audio. A new announcement is adopted only once that track has
 *     been on air for longer than the decoded buffer lead, i.e. when the ear
 *     actually reaches it.
 *   - Until then the old track keeps playing on the element clock, then the
 *     switch happens at the element position that corresponds to the heard
 *     boundary (overshoot included).
 *
 * The live Ogg timeline is continuous across tracks (verified against
 * ffprobe: packet PTS keeps growing), so element boundaries are only needed as
 * a fallback for same-title re-airings the server could not restamp. A
 * reconnect does zero currentTime, which is detected separately and resolved
 * from the air position.
 */
export type RadioServerTrack = {
  title: string
  artist: string
  album: string
  coverUrl: string | null
  year?: string
  trackKey?: string
  genre?: string
  likes?: number
  liked?: boolean
  isStationId?: boolean
  /** Epoch ms (server clock) at which the on-air track began. Used as the
   * stable identity of an airing; do not compare it with the client clock. */
  startTimestamp: number
  /** Seconds this airing has been on air, as measured by the server. Preferred
   * over startTimestamp so client/server clock skew cannot shift the UI. */
  airElapsed?: number
  duration: number
  source: 'live' | 'estimated'
}

type HeardReading = {
  track: RadioServerTrack
  /** Seconds into the heard track, element-clock driven. */
  elapsed: number
  /** Amount of element-confirmed boundaries since the last reorient. */
  boundaryCount: number
  /** False for the air-anchored first track, true once the ear leads. */
  elementDriven: boolean
}

/** currentTime dropping by this much can only be a media reload, not jitter. */
const RESET_DROP_SECONDS = 2
/** Divergence from air before a stalled element is re-anchored. */
const STALL_DIVERGENCE_SECONDS = 6

function rawAirElapsed(now: number, track: RadioServerTrack): number {
  if (typeof track.airElapsed === 'number') return track.airElapsed
  if (track.startTimestamp > 0) return (now - track.startTimestamp) / 1000
  return 0
}

function airElapsed(now: number, track: RadioServerTrack): number {
  return Math.max(0, rawAirElapsed(now, track))
}

/**
 * Two announcements are the same airing when they carry the same title *and*
 * the same startTimestamp. Titles repeat across a round, but the server
 * restamps every airing, so the timestamp distinguishes them.
 */
function sameBoundary(a: RadioServerTrack, b: RadioServerTrack): boolean {
  return a.title === b.title && a.startTimestamp === b.startTimestamp
}

export class RadioHeardClock {
  #current: { t: RadioServerTrack; startCt: number } | null = null
  #boundaryCount = 0
  #lastCt: number | null = null

  reset(): void {
    this.#current = null
    this.#boundaryCount = 0
    this.#lastCt = null
  }

  /**
   * Restart from an air anchor — radio start, or the shared element was
   * reloaded after a stall/reconnect, which zeroes currentTime.
   *
   * `lead` is how many seconds the listener is behind the source (the decoded
   * buffer in the media element). The air position must be reduced by it,
   * otherwise the whole clock sits `lead` seconds ahead of the audible audio.
   */
  reorient(ct: number, now: number, serverTrack: RadioServerTrack, lead = 0): void {
    const heardElapsed = Math.max(0, airElapsed(now, serverTrack) - Math.max(0, lead))
    this.#current = { t: serverTrack, startCt: ct - heardElapsed }
    this.#boundaryCount = 0
    this.#lastCt = ct
  }

  /**
   * Feed a server poll (air metadata) and the element clock. Returns the track
   * to display, or null when there is no server info yet.
   */
  observe(ct: number, now: number, serverTrack: RadioServerTrack, lead = 0): HeardReading | null {
    if (!this.#current) {
      this.reorient(ct, now, serverTrack, lead)
      return this.read(ct)
    }

    // A reloaded element restarts currentTime near zero. That is a reconnect,
    // not a track boundary: keep the announced track and re-anchor its heard
    // position from the air clock.
    if (this.#lastCt !== null && ct < this.#lastCt - RESET_DROP_SECONDS) {
      const heardElapsed = Math.max(0, airElapsed(now, serverTrack) - Math.max(0, lead))
      this.#current = { t: serverTrack, startCt: ct - heardElapsed }
      this.#lastCt = ct
      return this.read(ct)
    }
    this.#lastCt = ct

    let cur = this.#current

    if (!sameBoundary(cur.t, serverTrack)) {
      // The ear reaches the announced airing once it has been on air longer
      // than the buffer lead. Until then, keep hearing the old track; the next
      // poll (or the poll after) crosses the boundary with the overshoot folded
      // into startCt.
      const heardElapsed = rawAirElapsed(now, serverTrack) - Math.max(0, lead)
      if (heardElapsed >= 0) {
        this.#current = { t: serverTrack, startCt: ct - heardElapsed }
        cur = this.#current
        this.#boundaryCount++
      }
    } else {
      // Fallback for a same-title re-airing the server could not restamp: the
      // continuous element timeline keeps growing past the file duration.
      if (cur.t.duration > 0) {
        let position = ct - cur.startCt
        while (position >= cur.t.duration) {
          cur.startCt += cur.t.duration
          this.#boundaryCount++
          position = ct - cur.startCt
        }
      }
    }

    // A stall can stop currentTime while the source keeps playing. Re-anchor
    // only on a large divergence; normal buffer jitter is left alone so the
    // progress bar does not twitch. The fresh poll carries the current track's
    // air elapsed, so only run while the two describe the same airing.
    if (sameBoundary(cur.t, serverTrack) && lead > 0) {
      const heardElapsed = airElapsed(now, serverTrack) - Math.max(0, lead)
      const elementPosition = ct - cur.startCt
      const withinTrack = cur.t.duration <= 0 || heardElapsed <= cur.t.duration
      if (heardElapsed >= 0 && withinTrack && Math.abs(heardElapsed - elementPosition) > STALL_DIVERGENCE_SECONDS) {
        this.#current = { t: cur.t, startCt: ct - heardElapsed }
      }
    }

    return this.read(ct)
  }

  read(ct: number): HeardReading {
    const cur = this.#current
    if (!cur) {
      return {
        track: { title: '', artist: '', album: '', coverUrl: null, startTimestamp: 0, duration: 0, source: 'live' },
        elapsed: 0,
        boundaryCount: 0,
        elementDriven: false,
      }
    }
    const position = ct - cur.startCt
    const clamp = cur.t.duration > 0
    const elapsed = clamp ? Math.min(Math.max(position, 0), cur.t.duration) : Math.max(position, 0)
    return { track: cur.t, elapsed, boundaryCount: this.#boundaryCount, elementDriven: this.#boundaryCount > 0 }
  }
}
