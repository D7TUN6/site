import { clamp } from '@/player/order.js'
import { getAudioEngine } from '@/lib/audio/audio-engine.js'

export class AudioEngineManager {
  readonly #audio: HTMLAudioElement
  readonly #supportsOggOpus: boolean
  readonly #supportsNativeHls: boolean
  #playRequestInFlight = false
  #playRequestQueued = false
  #pendingAutoplay = false
  #listenersAttached = false
  #streamOffset = 0
  #internalReload = false
  #playRetryTimer: ReturnType<typeof setTimeout> | null = null
  #playRetryAttempts = 0
  // Incremented whenever pending/queued playback is cancelled (radio stop,
  // source swap). In-flight async play requests compare it after every await
  // so a stale request can neither start nor retry over the new source.
  #playGeneration = 0

  get playRequestInFlight() {
    return this.#playRequestInFlight
  }
  set playRequestInFlight(v: boolean) {
    this.#playRequestInFlight = v
  }
  get pendingAutoplay() {
    return this.#pendingAutoplay
  }
  set pendingAutoplay(v: boolean) {
    this.#pendingAutoplay = v
  }
  get listenersAttached() {
    return this.#listenersAttached
  }
  set listenersAttached(v: boolean) {
    this.#listenersAttached = v
  }
  get streamOffset() {
    return this.#streamOffset
  }
  set streamOffset(v: number) {
    this.#streamOffset = v
  }
  // True while a radio stream is being re-loaded internally (stall/error
  // recovery). The <audio> element may emit a transient `pause` during
  // load(); the bridge must not let that flip the UI's play/pause state.
  get internalReload() {
    return this.#internalReload
  }
  set internalReload(v: boolean) {
    this.#internalReload = v
  }
  get supportsOggOpus() {
    return this.#supportsOggOpus
  }
  get supportsNativeHls() {
    return this.#supportsNativeHls
  }

  constructor() {
    this.#audio = new Audio()
    this.#audio.preload = 'metadata'
    this.#audio.crossOrigin = 'anonymous'
    this.#audio.volume = 1
    this.#audio.muted = false
    this.#supportsOggOpus = this.#audio.canPlayType('audio/ogg; codecs="opus"') !== ''
    this.#supportsNativeHls = this.#audio.canPlayType('application/vnd.apple.mpegurl') !== ''
  }

  getAudioElement(): HTMLAudioElement {
    return this.#audio
  }

  canUseNativeHls(track: { streamUrl?: string | null }): boolean {
    return Boolean(track.streamUrl && this.#supportsNativeHls)
  }

  initEngine() {
    const engine = getAudioEngine()
    engine.init(this.#audio)
    engine.loadPersistedSettings()
  }

  attachSource() {
    getAudioEngine().attachSource()
  }

  setMasterGain(gain: number) {
    getAudioEngine().setMasterGain(gain)
  }

  setNormGain(gain: number) {
    getAudioEngine().setNormGain(gain)
  }

  async requestImmediatePlayback(): Promise<void> {
    if (this.#playRequestInFlight) {
      this.#playRequestQueued = true
      return
    }
    const generation = this.#playGeneration
    this.#playRequestInFlight = true
    this.#pendingAutoplay = false
    try {
      const engine = getAudioEngine()
      if (!(await engine.prepareForPlayback())) return
      if (generation !== this.#playGeneration) return
      const playPromise = this.#audio.play()
      await engine.resume()
      if (generation !== this.#playGeneration) {
        playPromise.catch(() => {})
        return
      }
      await playPromise
      if (generation !== this.#playGeneration) return
      this.#playRetryAttempts = 0
      this.#clearPlayRetryTimer()
    } catch {
      if (generation !== this.#playGeneration) return
      console.warn('Failed to request immediate playback')
      // A play() issued right after load() on a transcoding stream can be
      // interrupted before any data arrives. Keep the autoplay intent so the
      // canplay flush (or the bounded retry below) starts the track once it
      // is ready, instead of leaving it silent until a manual restart.
      if (this.#audio.paused && this.#audio.src) {
        this.#pendingAutoplay = true
        this.#schedulePlayRetry()
      }
    } finally {
      if (generation === this.#playGeneration) {
        this.#playRequestInFlight = false
        if (this.#playRequestQueued) {
          this.#playRequestQueued = false
          void this.requestImmediatePlayback()
        }
      }
    }
  }

  flushPendingAutoplay() {
    if (!this.#pendingAutoplay) return
    this.#pendingAutoplay = false
    void this.requestImmediatePlayback()
  }

  cancelPendingPlay() {
    this.#playGeneration++
    this.#pendingAutoplay = false
    this.#playRequestQueued = false
    this.#playRequestInFlight = false
    this.#playRetryAttempts = 0
    this.#clearPlayRetryTimer()
  }

  #clearPlayRetryTimer() {
    if (this.#playRetryTimer !== null) {
      clearTimeout(this.#playRetryTimer)
      this.#playRetryTimer = null
    }
  }

  #schedulePlayRetry() {
    if (this.#playRetryTimer !== null || this.#playRetryAttempts >= 8) return
    this.#playRetryAttempts += 1
    const delay = Math.min(400 * this.#playRetryAttempts, 2000)
    const generation = this.#playGeneration
    this.#playRetryTimer = setTimeout(() => {
      this.#playRetryTimer = null
      if (generation !== this.#playGeneration) return
      if (this.#pendingAutoplay) this.flushPendingAutoplay()
    }, delay)
  }

  computeBufferedTime(): number {
    let bufferedEnd = 0
    const current = this.#audio.currentTime || 0
    try {
      const ranges = this.#audio.buffered
      if (ranges && ranges.length > 0) {
        for (let i = 0; i < ranges.length; i += 1) {
          const start = ranges.start(i)
          const end = ranges.end(i)
          bufferedEnd = Math.max(bufferedEnd, end)
          if (current >= start && current <= end) {
            bufferedEnd = end
            break
          }
        }
      }
    } catch {
      console.warn('Failed to compute buffered time')
      bufferedEnd = 0
    }
    const duration = Number.isFinite(this.#audio.duration) ? this.#audio.duration : 0
    if (duration > 0) bufferedEnd = clamp(bufferedEnd, 0, duration)
    return this.#streamOffset + bufferedEnd
  }
}
