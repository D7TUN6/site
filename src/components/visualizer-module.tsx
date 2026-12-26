import { createEffect, Show, onCleanup, onMount } from 'solid-js'
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from './inline-icons'
import { usePlayer } from '@/features/player/usePlayer'
import { getAudioEngine } from '@/lib/audio/audio-engine.js'
import { HomeBlockTitle } from './home-module-chrome'
import type { Lang } from '@/types/content'

export function VisualizerModule(props: { lang: Lang; navigate: (href: string, event?: MouseEvent) => void }) {
  const player = usePlayer()
  let canvasRef: HTMLCanvasElement | undefined
  let raf = 0
  let scopeNode: { analyser: AnalyserNode; disconnect: () => void } | null = null

  const isPlaying = () =>
    Boolean(player.state.playing && ((player.state.queue && player.currentTrack()) || player.state.radioActive))
  const isRadio = () => player.state.radioActive
  const playTitle = () =>
    player.state.radioActive ? (player.state.radioTrack?.title ?? '--') : player.currentTrack()!.title
  const playArtist = () =>
    player.state.radioActive
      ? player.state.radioTrack?.artist || 'D7TUN6 · radio'
      : `${player.state.queue!.artist} // ${player.state.queue!.albumTitle}`

  let freqBuf: Uint8Array<ArrayBuffer> | null = null
  let scopeW = 0
  let scopeH = 0
  let scopeDpr = 0
  const SPECTRUM_BANDS = 48
  const bandVals = new Float32Array(SPECTRUM_BANDS)
  const bandPeaks = new Float32Array(SPECTRUM_BANDS)
  const rawVals = new Float32Array(SPECTRUM_BANDS)
  let lastTrackKey = ''

  const releaseScope = () => {
    cancelAnimationFrame(raf)
    raf = 0
    scopeNode?.disconnect()
    scopeNode = null
    scopeW = 0
    scopeH = 0
    scopeDpr = 0
  }

  createEffect(() => {
    if (isPlaying()) acquireScope()
    else releaseScope()
  })

  const acquireScope = () => {
    if (scopeNode) return
    const engine = getAudioEngine()
    const got = engine.createScopeAnalyser()
    if (!got || !canvasRef) return
    scopeNode = got
    // The idle/playing swap recreates the canvas element, resetting its
    // backing store to 300x150. Drop cached CSS dimensions so the next draw
    // resizes it to the live layout again.
    scopeW = 0
    scopeH = 0
    scopeDpr = 0
    drawScope()
  }

  const drawScope = () => {
    const canvas = canvasRef
    const node = scopeNode
    if (!canvas || !node) return
    // Stop the loop (and release the analyser) while paused; acquireScope
    // restarts it via the playing observer. The spectrum also runs with
    // effects off (low-perf tiers) - it is cheap and expected alive.
    if (!isPlaying()) {
      releaseScope()
      return
    }
    const dpr = window.devicePixelRatio || 1
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (w === 0 || h === 0) {
      raf = requestAnimationFrame(drawScope)
      return
    }
    const backingW = Math.max(1, Math.floor(w * dpr))
    const backingH = Math.max(1, Math.floor(h * dpr))
    if (w !== scopeW || h !== scopeH || dpr !== scopeDpr || canvas.width !== backingW || canvas.height !== backingH) {
      scopeW = w
      scopeH = h
      scopeDpr = dpr
      canvas.width = backingW
      canvas.height = backingH
    }
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (freqBuf === null || freqBuf.length !== node.analyser.frequencyBinCount) {
      freqBuf = new Uint8Array(node.analyser.frequencyBinCount)
    }
    node.analyser.getByteFrequencyData(freqBuf)
    const data = freqBuf
    ctx.fillStyle = 'rgba(7, 7, 12, 0.9)'
    ctx.fillRect(0, 0, w, h)
    const sr = node.analyser.context.sampleRate
    const trackKey = isRadio()
      ? `radio:${player.state.radioTrack?.trackKey ?? player.state.radioTrack?.title ?? ''}`
      : `${player.state.queue?.queueKey ?? ''}:${player.state.currentIndex}`
    if (trackKey !== lastTrackKey) {
      lastTrackKey = trackKey
      // Keep band values across the switch (they decay naturally / hold
      // through the reload gap); only stale peak caps reset.
      bandPeaks.fill(0)
    }
    const fMin = 20
    const fMax = Math.min(18000, sr / 2)
    const bw = w / SPECTRUM_BANDS
    let frameMax = 0
    for (let b = 0; b < SPECTRUM_BANDS; b++) {
      const f0 = fMin * Math.pow(fMax / fMin, b / SPECTRUM_BANDS)
      const f1 = fMin * Math.pow(fMax / fMin, (b + 1) / SPECTRUM_BANDS)
      const i0 = Math.max(1, Math.floor((f0 * node.analyser.fftSize) / sr))
      const i1 = Math.min(data.length, Math.max(i0 + 1, Math.ceil((f1 * node.analyser.fftSize) / sr)))
      let peak = 0
      for (let i = i0; i < i1; i++) if (data[i] > peak) peak = data[i]
      rawVals[b] = peak / 255
      if (rawVals[b] > frameMax) frameMax = rawVals[b]
    }
    // During a track-switch reload gap the analyser reads silence; hold
    // the last bars instead of decaying them into a compressed strip.
    const hold = frameMax === 0 && bandVals.some((v) => v > 0.01)
    for (let b = 0; b < SPECTRUM_BANDS; b++) {
      let val = bandVals[b]
      if (!hold) {
        val = Math.max(rawVals[b], bandVals[b] * 0.82)
        bandVals[b] = val
        bandPeaks[b] = Math.max(val, bandPeaks[b] * 0.985)
      }
      // Amplitude color: violet at low volume through magenta to hot pink.
      const clamped = Math.max(0, Math.min(1, val))
      const hue = 268 + clamped * 52
      ctx.fillStyle = `hsl(${hue.toFixed(1)} 92% ${(54 + clamped * 14).toFixed(1)}%)`
      const bh = clamped * h
      const barW = Math.max(1, bw - 1.5)
      ctx.fillRect(b * bw + 0.5, h - bh, barW, bh)
      ctx.globalAlpha = 0.9
      // Keep the peak cap inside the canvas when a band hits full scale.
      const peakY = Math.max(0, Math.min(h - 2, h - bandPeaks[b] * h - 2))
      ctx.fillRect(b * bw + 0.5, peakY, barW, 2)
      ctx.globalAlpha = 1
    }
    raf = requestAnimationFrame(drawScope)
  }

  onMount(() => {
    if (player.state.playing && !scopeNode) acquireScope()
  })

  onCleanup(() => {
    releaseScope()
  })

  const progress = () => {
    if (player.state.radioActive) {
      const np = player.state.radioTrack
      if (!np || np.duration <= 0) return 0
      return Math.max(0, Math.min(100, (np.elapsed / np.duration) * 100))
    }
    if (player.state.duration <= 0) return 0
    return Math.max(0, Math.min(100, (player.state.currentTime / player.state.duration) * 100))
  }

  return (
    <section class="home-block home-block-now" aria-label="Now playing">
      <HomeBlockTitle right={isPlaying() ? 'playing' : 'idle'}>now playing</HomeBlockTitle>
      <Show
        when={isPlaying() && (player.currentTrack() || player.state.radioActive)}
        fallback={
          <div class="home-now-idle">
            <div class="home-now-idle-signal">
              {'[ standby // no signal ]'}
            </div>
          </div>
        }
      >
        <div class="home-now-track">
          <div class="home-now-meta">
            <button
              class="home-now-title"
              type="button"
              onClick={() =>
                props.navigate(
                  isRadio() ? `/arts/radio` : `/arts/music/${player.state.queue!.queueKey}`,
                )
              }
            >
              {playTitle()}
            </button>
            <span class="home-now-artist">{playArtist()}</span>
          </div>
          <div class="home-now-controls">
            <button
              type="button"
              class="home-now-btn"
              aria-label="Previous"
              disabled={isRadio()}
              onClick={() => player.prevTrack()}
            >
              <SkipBackIcon class="home-now-icon" />
            </button>
            <button
              type="button"
              class="home-now-btn home-now-btn-main"
              aria-label={player.state.playing ? 'Pause' : 'Play'}
              onClick={() => player.togglePlayPause()}
            >
              <Show when={player.state.playing} fallback={<PlayIcon class="home-now-icon" />}>
                <PauseIcon class="home-now-icon" />
              </Show>
            </button>
            <button
              type="button"
              class="home-now-btn"
              aria-label="Next"
              disabled={isRadio()}
              onClick={() => player.nextTrack()}
            >
              <SkipForwardIcon class="home-now-icon" />
            </button>
          </div>
        </div>
        <canvas ref={canvasRef} class="home-scope" aria-label="Oscilloscope" />
        <div class="home-now-time">
          <Show
            when={isRadio()}
            fallback={
              <>
                <span>{fmtTrackTime(player.state.currentTime)}</span>
                <span>{fmtTrackTime(player.state.duration)}</span>
              </>
            }
          >
            <span>{fmtTrackTime(player.state.radioTrack?.elapsed ?? 0)}</span>
            <span>{fmtTrackTime(player.state.radioTrack?.duration ?? 0)}</span>
          </Show>
        </div>
        <div
          class="home-now-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={Math.max(isRadio() ? (player.state.radioTrack?.duration ?? 0) : player.state.duration, 1)}
          aria-valuenow={isRadio() ? (player.state.radioTrack?.elapsed ?? 0) : player.state.currentTime}
        >
          <span class="home-now-progress-fill" style={`width:${progress()}%`} />
        </div>
      </Show>
    </section>
  )
}

function fmtTrackTime(seconds: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '--:--'
  const s = Math.floor(seconds % 60)
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${Math.floor(seconds / 60)}:${String(s).padStart(2, '0')}`
}
