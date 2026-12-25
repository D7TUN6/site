import { createEffect, createMemo, createRoot, createSignal, onCleanup } from 'solid-js'
import { createStore, reconcile } from 'solid-js/store'
import { getAudioEngine } from '@/lib/audio/audio-engine.js'
import { getCollectionManifest } from '@/lib/releaseManifest.js'
import { buildPlayerQueueFromRelease } from '../queue.js'
import { clamp, buildSequentialOrder, buildShuffledOrder } from '../order.js'
import { PlayerStateManager } from '../core/PlayerState.js'
import { PlayerEngine } from '../core/PlayerEngine.js'
import {
  setQueue as actionsSetQueue,
  playTrack as actionsPlayTrack,
  nextTrack as actionsNextTrack,
  prevTrack as actionsPrevTrack,
  seekByRatio as actionsSeekByRatio,
  togglePlayPause as actionsTogglePlayPause,
  clearPlayer as actionsClearPlayer,
  moveToNextTrack as actionsMoveToNextTrack,
} from '../core/PlayerActions.js'
import { getTrackPlaybackUrl } from '../api/StreamApi.js'
import {
  readPersistedPlayerState,
  writePersistedPlayerState,
  clearPersistedPlayerState,
} from '../storage/PlayerStorage.js'
import { reportListener, getNowPlaying } from '@/lib/api/radio'
import { RadioHeardClock, type RadioServerTrack } from '@/features/player/radioHeardClock'
import type { GlobalPlayerQueue, RepeatMode, UpcomingTrack, PersistedPlayerState } from '../types.js'

const LOUD_TARGET_LUFS = -14

function computeNormalizationGain(
  trackLoudness: number | null | undefined,
  albumLoudness: number | null | undefined,
  context: 'album' | 'shuffle',
  mode: 'standard' | 'off',
): number {
  if (mode === 'off' || trackLoudness == null || !Number.isFinite(trackLoudness)) return 1
  const targetLufs = LOUD_TARGET_LUFS
  const reference =
    context === 'album' && albumLoudness != null && Number.isFinite(albumLoudness)
      ? Math.max(trackLoudness, albumLoudness)
      : trackLoudness
  const gainDb = targetLufs - reference
  // Attenuate only.
  return Math.pow(10, Math.min(0, gainDb) / 20)
}

let globalState: PlayerStateManager | null = null
let globalEngine: PlayerEngine | null = null
// Live-radio stream handling is shared across consumers the same way the
// engine is: only the radio page triggers start/stop, but the always-mounted
// NowPlayingBar must keep observing the stream after the page unmounts.
let radioPollTimer: number | null = null
let radioTickRaf: number | null = null
let radioPagehideAttached = false
// The radio UI must follow the *heard* audio, not the air metadata (the
// browser's decoded buffer runs ~1-4s ahead of the ear). The heard clock maps
// the element's currentTime to the playing track; the server poll only orients
// which track is on air and is never the trigger for a title switch.
let radioHeardClock: RadioHeardClock | null = null

/**
 * Seconds of already-downloaded audio ahead of the playback head. That is the
 * amount the listener trails the live source: the element plays currentTime,
 * while Icecast is already sending `buffered.end`. Pulls the air clock
 * back onto the audible timeline instead of leaving every title/progress
 * reading a buffer-length ahead.
 */
function radioBufferLead(el: HTMLAudioElement): number {
  try {
    const ranges = el.buffered
    if (!ranges || ranges.length === 0) return 0
    const end = ranges.end(ranges.length - 1)
    const lead = end - el.currentTime
    if (!Number.isFinite(lead)) return 0
    return Math.max(0, Math.min(4, lead))
  } catch {
    return 0
  }
}
// The DOM <audio> listeners and the engine subscription are shared module-wide
// in the style of globalState/globalEngine themselves: several components can
// mount the same core (always-mounted NowPlayingBar + route-level
// ReleasePlayer). Unmounting one of them must not tear the shared listeners
// down, or the surviving bar stops reacting to timeupdate/play/pause events.
// Balance consumers with a reference count and detach only at zero.
let sharedListenerRefCount = 0
let sharedCleanupListeners: (() => void) | null = null
let sharedUnsubEngine: (() => void) | null = null
let mediaSessionAttached = false

function getCore() {
  if (!globalState) globalState = new PlayerStateManager()
  if (!globalEngine) globalEngine = new PlayerEngine()
  return { state: globalState, engine: globalEngine }
}

async function buildQueueFromReleaseSlug(
  slug: string,
  collection?: 'music' | 'analogue' | 'exethyl' | 'unreleases',
): Promise<GlobalPlayerQueue | null> {
  const release = getCollectionManifest(collection ?? 'music').getBySlug(slug)
  if (!release) return null
  return buildPlayerQueueFromRelease(release, 'en', collection)
}

export function usePlayerSolid() {
  const { state, engine } = getCore()

  const [solidState, setSolidState] = createStore({ ...state.state })
  const unsubSolidSync = state.subscribeAll(() => setSolidState(reconcile({ ...state.state })))
  // Persist promptly when the track changes — a src swap does not always emit
  // a pause event, so resume state could otherwise lag one track behind.
  const unsubTrackPersist = state.subscribe('currentIndex', () => schedulePersist())

  let hasRestoredState = false
  let restoreLoadToken = 0
  let disposeVolume: (() => void) | null = null
  let persistTimer: number | null = null

  function persistState() {
    if (!state.state.queue) return clearPersistedPlayerState()
    const payload: PersistedPlayerState = {
      queueKey: state.state.queue.queueKey,
      collection: state.state.queue.collection,
      currentIndex: state.state.currentIndex,
      trackIndex: state.state.queue.tracks[state.state.currentIndex]?.index ?? null,
      currentTime: Number.isFinite(state.state.currentTime) ? state.state.currentTime : 0,
      volume: state.state.volume,
      muted: state.state.muted,
      shuffleEnabled: state.state.shuffleEnabled,
      repeatMode: state.state.repeatMode,
      hasStartedPlayback: state.state.hasStartedPlayback,
      playOrder: [...state.state.playOrder],
      orderPos: state.state.orderPos,
      wasPlaying: state.state.playing,
    }
    writePersistedPlayerState(payload)
  }

  function schedulePersist() {
    if (typeof window === 'undefined' || persistTimer !== null) return
    persistTimer = window.setTimeout(() => {
      persistTimer = null
      persistState()
    }, 1000)
  }

  function attachListeners() {
    sharedListenerRefCount++
    if (engine.audioEngineManager.listenersAttached) return
    const aem = engine.audioEngineManager
    const a = engine.audio
    const audioEngine = getAudioEngine()
    aem.initEngine()
    // Reverb and delay tails need the graph to keep rendering after pause, so
    // halting the context is deferred until the tail has had time to decay.
    let suspendTimer: number | null = null
    const cancelSuspend = () => {
      if (suspendTimer !== null) {
        window.clearTimeout(suspendTimer)
        suspendTimer = null
      }
    }
    const scheduleSuspend = () => {
      cancelSuspend()
      suspendTimer = window.setTimeout(() => {
        suspendTimer = null
        if (!state.state.playing) audioEngine.suspend()
      }, 15000)
    }
    const updateBufferedTime = () => {
      const buffered = aem.computeBufferedTime()
      const total = state.state.duration
      state.updateField('bufferedTime', total > 0 ? Math.min(buffered, total) : buffered)
    }
    const listeners: Array<[string, EventListener]> = [
      [
        'timeupdate',
        () => {
          state.setCurrentTime(aem.streamOffset + (a.currentTime || 0))
          engine.consecutiveAudioErrors = 0
          updateBufferedTime()
          const bucket = Math.floor(state.state.currentTime / 30)
          if (bucket !== engine.lastPersistedPlaybackBucket) {
            engine.lastPersistedPlaybackBucket = bucket
            schedulePersist()
          }
        },
      ],
      [
        'loadedmetadata',
        () => {
          const rawDuration = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : 0
          const trackMetaDuration =
            engine.savedTrackDuration ?? state.state.queue?.tracks[state.state.currentIndex]?.duration
          let effective: number
          const knownDuration =
            typeof trackMetaDuration === 'number' && trackMetaDuration > 0 ? trackMetaDuration : 0
          // Transcoded streams are chunked pipes with no length header, so the
          // element only estimates duration from buffered bytes and that
          // estimate drifts as playback progresses (and after a seek it covers
          // just the remaining segment). Lock those to the manifest track
          // length. Lossless file playback reports a real duration, so keep
          // preferring the element value there.
          if (audioEngine.state.quality === 'superb' && rawDuration > 0) {
            effective = rawDuration
          } else if (knownDuration > 0) {
            effective = knownDuration
          } else {
            effective = rawDuration
          }
          state.setDuration(effective)
          engine.savedTrackDuration = null
          updateBufferedTime()
          if (engine.pendingRestoreTime != null && effective > 0) {
            const nextTime = clamp(engine.pendingRestoreTime, 0, effective)
            a.currentTime = nextTime
            state.setCurrentTime(nextTime)
            engine.pendingRestoreTime = null
          }
        },
      ],
      [
        'durationchange',
        () => {
          const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : 0
          if (dur <= 0 || state.state.duration === dur) return
          // Transcoded pipe estimates change as bytes buffer; adopting them
          // makes the reported track length drift. Only take the element
          // duration for lossless playback or when no manifest length is known.
          const knownDuration =
            engine.savedTrackDuration ?? state.state.queue?.tracks[state.state.currentIndex]?.duration ?? 0
          if (audioEngine.state.quality !== 'superb' && knownDuration > 0) return
          state.setDuration(dur)
          updateBufferedTime()
        },
      ],
      ['progress', updateBufferedTime],
      ['canplay', () => aem.flushPendingAutoplay()],
      [
        'play',
        () => {
          state.setPlaying(true)
          state.updateField('hasStartedPlayback', true)
          cancelSuspend()
          audioEngine.resumeContext()
        },
      ],
      [
        'pause',
        () => {
          // Radio reconnects re-load the same <audio> element; some browsers emit
          // a transient `pause` during load(). Ignore it so the listen/stop UI
          // does not flicker while the stream recovers.
          if (state.state.radioActive && aem.internalReload) return
          state.setPlaying(false)
          // Keep the DSP graph rendering while the effects tail decays, then
          // suspend so a paused page is not burning CPU on the worklet.
          scheduleSuspend()
          persistState()
        },
      ],
      [
        'ended',
        () => {
          // Live radio never ends; if it does (server restarted mid-stream) the
          // RadioStreamEngine owns the reconnect. Never advance the track queue.
          if (state.state.radioActive) return
          actionsMoveToNextTrack(state, engine, true)
          persistState()
        },
      ],
      [
        'error',
        async () => {
          // Only react to errors during active playback requests — idle metadata
          // failures (e.g. after loadBlank) must not skip tracks.
          // Also handle failures when audio.src is set (track load in-flight but
          // pendingAutoplay was consumed early by flushPendingAutoplay).
          if (!state.state.playing && !aem.pendingAutoplay && !a.src) return
          if (state.state.radioActive) {
            // Live radio reconnects itself through the RadioStreamEngine backoff
            // loop (same src reload — never recreates the <audio>/AudioContext,
            // so the DSP visualizer chain survives). Advancing the 1-track queue
            // here would just loop back into the same broken stream.
            return
          }
          engine.consecutiveAudioErrors += 1
          const limit = Math.max(state.state.queue?.tracks.length ?? 1, 1)
          if (engine.consecutiveAudioErrors > limit) {
            console.warn('audio: too many consecutive source errors — stopping')
            aem.pendingAutoplay = false
            state.setPlaying(false)
            return
          }
          console.warn('audio source failed — advancing to next track')
          actionsMoveToNextTrack(state, engine, true)
        },
      ],
    ]
    for (const [ev, fn] of listeners) a.addEventListener(ev, fn)
    sharedCleanupListeners = () => {
      cancelSuspend()
      for (const [ev, fn] of listeners) a.removeEventListener(ev, fn)
    }
    let lastEngineQuality = audioEngine.state.quality
    sharedUnsubEngine = audioEngine.subscribe((s) => {
      if (s.quality !== lastEngineQuality) {
        lastEngineQuality = s.quality
        const queue = state.state.queue
        const track = queue?.tracks[state.state.currentIndex]
        const slug = queue?.queueKey
        if (!slug || !track) return
        // Transcoding presets start a fresh ffmpeg stream on every request, so
        // resume from the current position by re-requesting with a start offset.
        if (s.quality !== 'superb') {
          const dur = state.state.duration
          const ratio = dur > 0 ? state.state.currentTime / dur : 0
          engine.seekByQualityStream(slug, track, ratio, dur, state.state.playing, queue.collection)
          return
        }
        // superb (lossless source) streams are seekable, so a plain reload can
        // restore the position on the loadedmetadata event.
        aem.streamOffset = 0
        const wasPlaying = state.state.playing
        engine.savedTrackDuration = state.state.duration > 0 ? state.state.duration : null
        engine.pendingRestoreTime = state.state.currentTime
        a.pause()
        void engine.attachTrackSource(track, queue, wasPlaying)
      }
    })
    aem.listenersAttached = true
  }

  const audioStateManager = getAudioEngine().audioStateManager
  const [normMode, setNormMode] = createSignal(audioStateManager.state.normalizationMode)

  const unsubNormSync = audioStateManager.subscribe((s) => {
    setNormMode(s.normalizationMode)
  })
  onCleanup(() => unsubNormSync())

  disposeVolume = createRoot((dispose) => {
    createEffect(() => {
      const baseVolume = solidState.muted ? 0 : solidState.volume
      const mode = normMode()
      let normGain = 1
      if (solidState.queue && !solidState.radioActive) {
        const track = solidState.queue.tracks[solidState.currentIndex]
        if (track) {
          const isShuffle = solidState.shuffleEnabled
          const context = isShuffle ? 'shuffle' : 'album'
          let tl = track.trackLoudness
          let al = track.albumLoudness
          if (tl == null || al == null) {
            const release = getCollectionManifest(solidState.queue!.collection ?? 'music').getBySlug(
              solidState.queue!.queueKey,
            )
            if (release) {
              const rt = release.tracks.find((t) => t.index === track.index)
              if (rt) {
                if (tl == null) tl = rt.trackLoudness ?? null
                if (al == null) al = rt.albumLoudness ?? null
              }
            }
          }
          normGain = computeNormalizationGain(tl, al, context, mode)
        }
      }
      const audioEngine = getAudioEngine()
      audioEngine.setMasterGain(baseVolume)
      audioEngine.setNormGain(normGain)
    })
    return dispose
  })

  function restorePersistedState() {
    if (typeof window === 'undefined' || hasRestoredState) return
    hasRestoredState = true
    const persisted = readPersistedPlayerState()
    if (!persisted?.queueKey) return
    const token = ++restoreLoadToken
    void buildQueueFromReleaseSlug(persisted.queueKey, persisted.collection)
      .then((q) => {
        if (token !== restoreLoadToken || !q || q.tracks.length === 0 || state.state.queue) return
        state.setQueue(q)
        // Remap the saved position by track identity: the queue shape may have
        // changed since the state was written (e.g. pre-order flags now filter
        // tracks out), so a blind clamp could point at the wrong track.
        let restoredPos = -1
        let trustedTime = false
        if (typeof persisted.trackIndex === 'number') {
          restoredPos = q.tracks.findIndex((t) => t.index === persisted.trackIndex)
          trustedTime = restoredPos >= 0
        }
        if (restoredPos < 0) {
          const sameShape = Array.isArray(persisted.playOrder) && persisted.playOrder.length === q.tracks.length
          if (sameShape) {
            restoredPos = clamp(persisted.currentIndex ?? 0, 0, q.tracks.length - 1)
            trustedTime = true
          } else {
            restoredPos = 0
          }
        }
        const restoredTime = trustedTime ? Math.max(0, persisted.currentTime || 0) : 0
        state.setState({
          currentIndex: restoredPos,
          currentTime: restoredTime,
          duration:
            typeof q.tracks[restoredPos]?.duration === 'number' ? (q.tracks[restoredPos]?.duration as number) : 0,
          volume: clamp(persisted.volume ?? 1, 0, 1),
          muted: Boolean(persisted.muted),
          shuffleEnabled: Boolean(persisted.shuffleEnabled),
          hasStartedPlayback: Boolean(persisted.hasStartedPlayback),
        })
        const mode = persisted.repeatMode
        state.updateField('repeatMode', mode === 'all' || mode === 'one' ? mode : 'off')
        const validOrder =
          Array.isArray(persisted.playOrder) &&
          persisted.playOrder.length === q.tracks.length &&
          persisted.playOrder.every((v) => Number.isInteger(v) && v >= 0 && v < q.tracks.length)
        const order = validOrder
          ? [...persisted.playOrder]
          : state.state.shuffleEnabled
            ? buildShuffledOrder(q.tracks.length, state.state.currentIndex)
            : buildSequentialOrder(q.tracks.length)
        state.updateField('playOrder', order)
        state.updateField(
          'orderPos',
          clamp(
            validOrder
              ? (persisted.orderPos ?? order.indexOf(state.state.currentIndex))
              : order.indexOf(state.state.currentIndex),
            0,
            Math.max(order.length - 1, 0),
          ),
        )
        state.updateField(
          'trackDurations',
          Object.fromEntries(
            q.tracks
              .map((t) => [getTrackPlaybackUrl(t, q), t.duration])
              .filter((e): e is [string, number] => typeof e[1] === 'number'),
          ),
        )
        engine.audioEngineManager.streamOffset = 0
        engine.pendingRestoreTime = state.state.currentTime
        void engine.attachTrackSource(q.tracks[state.state.currentIndex], q, false)
      })
      .catch(() => clearPersistedPlayerState())
  }

  attachListeners()
  restorePersistedState()

  // ── Radio ────────────────────────────────────────────────────────────────
  // The server's NowPlayingTracker records startTimestamp (epoch ms) when the
  // on-air title changes (+ catalog match). That wall clock runs ahead of the
  // ear by the browser's stream buffer, so once the element clock is live it
  // drives the displayed position and title switches; the server value is the
  // air anchor for the unfinished first/reconnect track and the paused state.

  async function refreshRadioTrack() {
    if (!state.state.radioActive) return
    const np = await getNowPlaying()
    if (!state.state.radioActive || !np.ok || !np.title) return
    const now = Date.now()
    const serverTrack: RadioServerTrack = {
      title: np.title,
      artist: np.artist ?? '',
      album: np.album ?? '',
      coverUrl: np.coverUrl ?? null,
      year: np.year,
      trackKey: np.trackKey,
      genre: np.genre,
      likes: np.likes,
      liked: np.liked,
      isStationId: np.isStationId,
      startTimestamp: np.startTimestamp ?? (np.position != null ? now - np.position * 1000 : now),
      // Server-measured air position; immune to client/server clock skew.
      airElapsed: typeof np.position === 'number' ? np.position : np.elapsed,
      duration: np.duration ?? 0,
      source: np.source ?? 'live',
    }
    const el = engine.audio
    const usable =
      radioHeardClock !== null &&
      el != null &&
      Number.isFinite(el.currentTime) &&
      (el.currentTime ?? 0) > 0 &&
      !el.paused
    const ct = usable ? el.currentTime : 0
    // Decoded-buffer depth: the ear is this far behind the source clock.
    const lead = usable ? radioBufferLead(el) : 0

    if (usable && radioHeardClock) {
      // The clock owns reconnect/reset handling: a reloaded element zeroes
      // currentTime, which it resolves from the heard air position.
      const reading = radioHeardClock.observe(ct, now, serverTrack, lead)
      if (reading && reading.track.title) {
        // The ear can still be finishing the previous airing while the server
        // already announces the next one. Keep that airing's next-up list
        // until the heard track itself switches, otherwise it visibly jumps
        // a whole decoded buffer ahead of the audio.
        const heardMatchesServer =
          reading.track.title === serverTrack.title &&
          reading.track.startTimestamp === serverTrack.startTimestamp
        const upcoming = heardMatchesServer
          ? (np.upcoming ?? [])
          : (state.state.radioTrack?.upcoming ?? [])
        state.setState({
          radioTrack: {
            title: reading.track.title,
            artist: reading.track.artist || 'D7TUN6',
            album: reading.track.album,
            coverUrl: reading.track.coverUrl,
            year: reading.track.year,
            trackKey: reading.track.trackKey,
            genre: reading.track.genre,
            likes: reading.track.likes,
            liked: reading.track.liked,
            isStationId: reading.track.isStationId,
            elapsed: reading.elapsed,
            duration: reading.track.duration,
            upcoming,
            source: reading.track.source,
          },
        })
        return
      }
    }

    // Element clock unavailable (paused, pre-roll, stalled) — server air snapshot.
    const duration = serverTrack.duration
    let elapsed = typeof serverTrack.airElapsed === 'number'
      ? serverTrack.airElapsed
      : (now - serverTrack.startTimestamp) / 1000
    if (duration > 0) elapsed = Math.max(0, Math.min(elapsed, duration))
    state.setState({
      radioTrack: {
        title: serverTrack.title,
        artist: serverTrack.artist || 'D7TUN6',
        album: serverTrack.album,
        coverUrl: serverTrack.coverUrl,
        year: serverTrack.year,
        trackKey: serverTrack.trackKey,
        genre: serverTrack.genre,
        likes: serverTrack.likes,
        liked: serverTrack.liked,
        isStationId: serverTrack.isStationId,
        elapsed,
        duration,
        upcoming: np.upcoming ?? [],
        source: serverTrack.source,
      },
    })
  }

  // The metadata poll lands every few seconds, but the ear moves every frame.
  // Interpolate the heard position from the element clock so the progress bar
  // advances continuously between polls.
  function tickRadioClock() {
    radioTickRaf = window.requestAnimationFrame(tickRadioClock)
    if (!radioHeardClock) return
    const el = engine.audio
    const track = state.state.radioTrack
    if (!el || !track || el.paused) return
    const ct = el.currentTime
    if (!Number.isFinite(ct) || ct <= 0) return
    const reading = radioHeardClock.read(ct)
    if (!reading.track.title || reading.track.title !== track.title) return
    const elapsed = track.duration > 0 ? Math.min(reading.elapsed, track.duration) : reading.elapsed
    if (Math.abs(elapsed - track.elapsed) < 0.05) return
    state.updateField('radioTrack', { ...track, elapsed })
  }

  function startRadioClock() {
    if (radioTickRaf !== null) return
    radioTickRaf = window.requestAnimationFrame(tickRadioClock)
  }

  function stopRadioClock() {
    if (radioTickRaf !== null) window.cancelAnimationFrame(radioTickRaf)
    radioTickRaf = null
  }

  function startRadioPolling() {
    stopRadioPolling()
    let tick = 0
    radioPollTimer = window.setInterval(() => {
      tick++
      refreshRadioTrack().catch(() => {})
      if (tick % 5 === 0) reportListener(0).catch(() => {})
    }, 3000)
    startRadioClock()
  }

  function stopRadioPolling() {
    if (radioPollTimer !== null) clearInterval(radioPollTimer)
    radioPollTimer = null
    stopRadioClock()
  }

  function teardownRadio() {
    if (!state.state.radioActive) return
    stopRadioPolling()
    engine.teardownRadioStream()
    engine.audioEngineManager.cancelPendingPlay()
    engine.audio.pause()
    engine.audio.removeAttribute('src')
    engine.audio.load()
    engine.audioEngineManager.streamOffset = 0
    engine.pendingRestoreTime = null
    engine.lastPersistedPlaybackBucket = -1
    radioHeardClock?.reset()
    state.setState({ radioActive: false, radioTrack: null, playing: false })
    reportListener(-1).catch(() => {})
  }

  // Stopping the radio pauses the same live stream instead of destroying its
  // source. Pressing listen again then resumes the buffered stream where the
  // listener left off rather than jumping to the live edge and announcing a
  // different track. Local playback still tears the radio stream down.
  function pauseRadio(): void {
    if (!state.state.radioActive) return
    stopRadioPolling()
    engine.pause()
    state.setState({ playing: false })
    reportListener(-1).catch(() => {})
  }

  async function doStartRadio(): Promise<void> {
    if (!radioHeardClock) radioHeardClock = new RadioHeardClock()
    const resuming = engine.audio.src.includes('/api/radio/stream')
    if (!resuming) radioHeardClock.reset()
    state.updateField('hasStartedPlayback', true)
    state.updateField('radioActive', true)
    state.updateField('radioTrack', null)
    state.updateField('currentTime', 0)
    state.updateField('duration', 0)
    state.updateField('bufferedTime', 0)
    try {
      await reportListener(1)
    } catch {}
    const started = await engine.attachRadioStream(() => state.state.radioActive && state.state.playing)
    if (!started) {
      console.warn('radio: native ogg playback unavailable — stopping')
      stopRadioPolling()
      reportListener(-1).catch(() => {})
      state.setState({ radioActive: false, playing: false })
      return
    }
    startRadioPolling()
    if (!radioPagehideAttached) {
      radioPagehideAttached = true
      window.addEventListener('pagehide', () => {
        if (state.state.radioActive) reportListener(-1).catch(() => {})
      })
    }
    refreshRadioTrack().catch(() => {})
  }

  async function startRadio(): Promise<void> {
    if (state.state.radioActive) return
    if (state.state.queue) {
      actionsClearPlayer(state, engine)
      engine.lastPersistedPlaybackBucket = -1
    }
    await doStartRadio()
  }

  // Ensure listeners stay alive across route changes: the shared core served
  // both the always-mounted NowPlayingBar and the route-level ReleasePlayer, so
  // only the last consumer should detach the shared listeners. See module scope.
  onCleanup(() => {
    unsubSolidSync?.()
    unsubTrackPersist?.()
    disposeVolume?.()
    sharedListenerRefCount = Math.max(0, sharedListenerRefCount - 1)
    if (sharedListenerRefCount === 0) {
      sharedCleanupListeners?.()
      sharedCleanupListeners = null
      sharedUnsubEngine?.()
      sharedUnsubEngine = null
      engine.audioEngineManager.listenersAttached = false
    }
  })

  function setupMediaSession() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || mediaSessionAttached) return
    mediaSessionAttached = true
    const ms = navigator.mediaSession
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler)
      } catch {}
    }
    set('play', () => {
      if (state.state.radioActive) {
        engine.audioEngineManager.pendingAutoplay = true
        engine.audioEngineManager.flushPendingAutoplay()
      } else {
        actionsTogglePlayPause(state, engine)
      }
    })
    set('pause', () => engine.pause())
    set('stop', () => {
      if (state.state.radioActive) teardownRadio()
      else {
        engine.pause()
        state.setPlaying(false)
      }
    })
    set('nexttrack', () => {
      if (!state.state.radioActive) actionsNextTrack(state, engine)
    })
    set('previoustrack', () => {
      if (!state.state.radioActive) actionsPrevTrack(state, engine)
    })
    const seekTo = (time: number) => {
      if (state.state.radioActive) return
      const duration = state.state.duration
      if (duration > 0) actionsSeekByRatio(state, engine, clamp(time / duration, 0, 1))
    }
    set('seekto', (details) => {
      if (typeof details.seekTime === 'number') seekTo(details.seekTime)
    })
    set('seekbackward', (details) => {
      if (state.state.radioActive) return
      seekTo(state.state.currentTime - (details.seekOffset ?? 10))
    })
    set('seekforward', (details) => {
      if (state.state.radioActive) return
      seekTo(state.state.currentTime + (details.seekOffset ?? 10))
    })
  }

  setupMediaSession()

  createEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
    const ms = navigator.mediaSession
    const radio = solidState.radioActive ? solidState.radioTrack : null
    const queue = solidState.queue
    const track = queue?.tracks[solidState.currentIndex] ?? null
    const title = radio?.title || track?.title
    if (!title) {
      ms.metadata = null
      ms.playbackState = 'none'
      return
    }
    const artist = radio?.artist || queue?.artist || 'D7TUN6'
    const album = radio?.album || queue?.albumTitle || ''
    const cover = radio?.coverUrl || queue?.coverUrl || null
    const artwork: MediaImage[] = []
    if (cover) {
      try {
        const src = new URL(cover, window.location.origin).href
        const ext = src.split('?')[0].split('.').pop()?.toLowerCase()
        const type = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
        artwork.push({ src, sizes: '512x512', type })
      } catch {}
    }
    try {
      ms.metadata = new MediaMetadata({ title, artist, album, artwork })
    } catch {}
    ms.playbackState = solidState.playing ? 'playing' : solidState.hasStartedPlayback ? 'paused' : 'none'
    const duration = solidState.duration
    if (duration > 0 && typeof ms.setPositionState === 'function') {
      try {
        ms.setPositionState({
          duration,
          playbackRate: engine.audio.playbackRate || 1,
          position: clamp(solidState.currentTime, 0, duration),
        })
      } catch {}
    }
  })

  const currentTrack = createMemo(() => solidState.queue?.tracks[solidState.currentIndex] ?? null)
  const upcomingTracks = createMemo<UpcomingTrack[]>(() => {
    const queue = solidState.queue
    if (!queue || solidState.playOrder.length === 0) return []
    const durations = solidState.trackDurations
    const tail = solidState.playOrder.slice(solidState.orderPos + 1)
    const indices =
      solidState.repeatMode === 'all' ? [...tail, ...solidState.playOrder.slice(0, solidState.orderPos)] : tail
    return indices.slice(0, 24).reduce<UpcomingTrack[]>((acc, index) => {
      const track = queue.tracks[index]
      if (!track) return acc
      const playbackUrl = getTrackPlaybackUrl(track, queue)
      acc.push({ index, track, duration: typeof durations[playbackUrl] === 'number' ? durations[playbackUrl] : null })
      return acc
    }, [])
  })

  return {
    state: solidState,
    currentTrack,
    upcomingTracks,
    radioActive: () => state.state.radioActive,
    setQueue: (nextQueue: GlobalPlayerQueue) => {
      teardownRadio()
      actionsSetQueue(state, engine, nextQueue)
    },
    togglePlayPause: () => {
      if (state.state.radioActive) {
        if (engine.paused) {
          engine.audioEngineManager.pendingAutoplay = true
          engine.audioEngineManager.flushPendingAutoplay()
        } else {
          engine.pause()
        }
        return
      }
      actionsTogglePlayPause(state, engine)
    },
    playTrack: (index: number) => {
      teardownRadio()
      actionsPlayTrack(state, engine, index)
    },
    nextTrack: () => {
      if (state.state.radioActive) return
      actionsNextTrack(state, engine)
    },
    prevTrack: () => {
      if (state.state.radioActive) return
      actionsPrevTrack(state, engine)
    },
    seekByRatio: (ratio: number) => {
      if (state.state.radioActive) return
      actionsSeekByRatio(state, engine, ratio)
    },
    setVolume: (value: number) => {
      const next = clamp(value, 0, 1)
      state.updateField('volume', next)
      if (next > 0 && state.state.muted) state.updateField('muted', false)
    },
    toggleMute: () => state.updateField('muted', !state.state.muted),
    toggleShuffle: () => {
      if (state.state.radioActive || !state.state.queue) return
      const next = !state.state.shuffleEnabled
      state.updateField('shuffleEnabled', next)
      if (next) {
        state.updateField('playOrder', buildShuffledOrder(state.state.queue.tracks.length, state.state.currentIndex))
        state.updateField('orderPos', 0)
      } else {
        state.updateField('playOrder', buildSequentialOrder(state.state.queue.tracks.length))
        state.updateField('orderPos', state.state.currentIndex)
      }
    },
    cycleRepeatMode: () => {
      if (state.state.radioActive) return
      const modes: RepeatMode[] = ['off', 'all', 'one']
      const idx = modes.indexOf(state.state.repeatMode)
      state.updateField('repeatMode', modes[(idx + 1) % modes.length])
    },
    startRadio,
    stopRadio: pauseRadio,
    toggleRadio: () => {
      if (state.state.radioActive) pauseRadio()
      else void startRadio()
    },
    clearPlayer: () => {
      teardownRadio()
      actionsClearPlayer(state, engine)
      engine.lastPersistedPlaybackBucket = -1
      persistState()
    },
    destroy: () => {
      unsubSolidSync?.()
      unsubTrackPersist?.()
      disposeVolume?.()
      disposeVolume = null
      if (sharedListenerRefCount > 0) {
        sharedListenerRefCount--
        if (sharedListenerRefCount === 0) {
          sharedCleanupListeners?.()
          sharedCleanupListeners = null
          sharedUnsubEngine?.()
          sharedUnsubEngine = null
          engine.audioEngineManager.listenersAttached = false
        }
      }
    },
  }
}
