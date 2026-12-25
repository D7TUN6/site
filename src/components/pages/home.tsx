import { createEffect, createMemo, createSignal, For, Show, onCleanup, onMount } from 'solid-js'
import { PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from '../inline-icons'
import { usePlayer } from '@/features/player/usePlayer'
import { getAudioEngine } from '@/lib/audio/audio-engine.js'
import { getAllReleases } from '@/lib/releaseManifest.js'
import { getAllNewsPosts, getAllBlogPosts } from '@/lib/blog'
import {
  getHomeSystem,
  getHomeProduction,
  type HomeSystem,
  type ProductionStatus,
  type ProductionService,
} from '@/lib/api/home'
import type { Lang, ReleaseEntry } from '@/types/content'
import { BioSections } from './bio'
import { SpecialSections } from './special'

const BAR_WIDTH = 16

// The first data fill for each home section lands on its own macrotask,
// spaced a few hundred ms apart, so the module commits never stack into a
// single long task with hydration. Intervals keep calling live.
let firstLoadScheduled = 0
function scheduleFirstLoad(fn: () => void) {
  const slot = 150 + (firstLoadScheduled++ % 6) * 150
  window.setTimeout(fn, slot)
}

type HomeNavigate = (href: string, event?: MouseEvent) => void

function asciiBar(frac: number, width = BAR_WIDTH): { on: string; off: string; frac01: number } {
  const value = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0))
  const filled = Math.round(value * width)
  const on = '\u2588'.repeat(filled)
  const off = '\u00b7'.repeat(width - filled)
  return { on, off, frac01: value }
}

function fmtUptime(sec: number): string {
  if (!Number.isFinite(sec)) return '--'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

const YEKT_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Yekaterinburg',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function fmtClock(timestamp: number): string {
  return YEKT_CLOCK.format(timestamp)
}

function HomeBlockTitle(props: { children: string; right?: string }) {
  return (
    <h2 class="home-block-title">
      <span class="home-block-title-bracket">[ </span>
      {props.children}
      <span class="home-block-title-bracket"> ]</span>
      <Show when={props.right}>
        <span class="home-block-title-right">{props.right}</span>
      </Show>
    </h2>
  )
}

// ── Offline module placeholder ─────────────────────────────────

const OFFLINE_PALETTE = [
  'var(--accent-hot)',
  'var(--accent-color)',
  'var(--ok-color)',
  'var(--warning-color)',
  'var(--danger-color)',
  'var(--text-color)',
] as const

type OfflineKind = 'system' | 'github' | 'production'

function DvdMark() {
  return (
    <svg viewBox="0 0 128 64" aria-hidden="true">
      <ellipse class="home-offline-dvd-ring" cx="64" cy="29" rx="57" ry="25" />
      <text class="home-offline-dvd-word" x="64" y="38" text-anchor="middle">
        DVD
      </text>
      <text class="home-offline-dvd-sub" x="64" y="51" text-anchor="middle">
        VIDEO
      </text>
    </svg>
  )
}

// The ghost is the normal module body with empty values: it is invisible but
// keeps the block at its healthy height while the placeholder bounces inside.
function OfflineGhost(props: { kind: OfflineKind; lang: Lang }) {
  return (
    <Show when={props.kind === 'system'} fallback={<ProductionSkeleton />}>
      <SystemRows data={() => null} copy={systemCopy(props.lang)} />
    </Show>
  )
}

function ModuleOffline(props: { kind: OfflineKind; lang: Lang }) {
  let stage!: HTMLDivElement
  let logo!: HTMLDivElement
  let raf = 0
  let running = false
  let reduced = false
  let last = 0
  let x = 0
  let y = 0
  let vx = 0
  let vy = 0
  let w = 0
  let h = 0
  let lw = 0
  let lh = 0
  let color = 0

  const paint = () => {
    logo.style.color = OFFLINE_PALETTE[color % OFFLINE_PALETTE.length]
  }

  const nextColor = () => {
    color += 1
    paint()
  }

  const measure = () => {
    w = stage.clientWidth
    h = stage.clientHeight
    lw = logo.offsetWidth
    lh = logo.offsetHeight
  }

  const place = () => {
    x = Math.max(0, Math.min(x, Math.max(0, w - lw)))
    y = Math.max(0, Math.min(y, Math.max(0, h - lh)))
    logo.style.transform = `translate3d(${x}px, ${y}px, 0)`
  }

  const step = (now: number) => {
    if (!running) return
    const dt = Math.min(64, now - last)
    last = now
    x += (vx * dt) / 1000
    y += (vy * dt) / 1000
    const maxX = Math.max(0, w - lw)
    const maxY = Math.max(0, h - lh)
    let hit = false
    if (maxX > 0) {
      if (x <= 0) {
        x = 0
        vx = Math.abs(vx)
        hit = true
      } else if (x >= maxX) {
        x = maxX
        vx = -Math.abs(vx)
        hit = true
      }
    } else {
      x = 0
    }
    if (maxY > 0) {
      if (y <= 0) {
        y = 0
        vy = Math.abs(vy)
        hit = true
      } else if (y >= maxY) {
        y = maxY
        vy = -Math.abs(vy)
        hit = true
      }
    } else {
      y = 0
    }
    if (hit) nextColor()
    logo.style.transform = `translate3d(${x}px, ${y}px, 0)`
    raf = requestAnimationFrame(step)
  }

  const start = () => {
    if (running || reduced) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(step)
  }

  const stop = () => {
    running = false
    cancelAnimationFrame(raf)
  }

  const kick = () => {
    if (reduced) return
    const angle = Math.random() * Math.PI * 2
    vx = Math.cos(angle) * 120
    vy = Math.sin(angle) * 120
    nextColor()
    logo.classList.add('is-kicked')
    window.setTimeout(() => logo.classList.remove('is-kicked'), 180)
    start()
  }

  onMount(() => {
    reduced = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    measure()
    if (reduced) {
      x = Math.max(0, (w - lw) / 2)
      y = Math.max(0, (h - lh) / 2)
      paint()
      place()
      return
    }

    const speed = 86
    const angle = (0.12 + Math.random() * 0.76) * Math.PI
    vx = Math.cos(angle) * speed
    vy = Math.sin(angle) * speed
    x = Math.random() * Math.max(0, w - lw)
    y = Math.random() * Math.max(0, h - lh)
    paint()
    place()

    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            if (entries[0]?.isIntersecting) start()
            else stop()
          })
    if (io) io.observe(stage)
    else start()

    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            measure()
            place()
          })
    if (ro) ro.observe(stage)

    const onClick = () => kick()
    logo.addEventListener('click', onClick)
    onCleanup(() => {
      stop()
      io?.disconnect()
      ro?.disconnect()
      logo.removeEventListener('click', onClick)
    })
  })

  return (
    <div class="home-offline" role="status" aria-label="[module offline...]">
      <div class="home-offline-ghost" aria-hidden="true">
        <OfflineGhost kind={props.kind} lang={props.lang} />
      </div>
      <div class="home-offline-label" aria-hidden="true">
        [module offline...]
      </div>
      <div class="home-offline-stage" aria-hidden="true" ref={stage}>
        <div class="home-offline-dvd" ref={logo} title="DVD">
          <DvdMark />
        </div>
      </div>
    </div>
  )
}

// ── System status ───────────────────────────────────────────────

type SystemCopy = {
  uptimeSite: string
  uptimeHost: string
  load: string
  cpu: string
  cores: string
  model: string
  mem: string
  memUsed: string
  activeNodes: string
  nixos: string
  waiting: string
  unreachable: string
}

function systemCopy(_lang: Lang): SystemCopy {
  return {
        uptimeSite: 'uptime site',
        uptimeHost: 'uptime host',
        load: 'load 1/5/15',
        cpu: 'cpu',
        cores: 'cores',
        model: 'model',
        mem: 'mem',
        memUsed: 'mem used',
        activeNodes: 'active_nodes',
        nixos: 'nixos',
        waiting: 'waiting…',
        unreachable: 'system metrics unreachable',
      }
}

// Renders every metric row from the very first paint so the block keeps a
// stable height; missing data shows `--` instead of growing the layout.
function SystemRows(props: { data: () => HomeSystem | null; copy: SystemCopy }) {
  const d = createMemo(() => props.data())
  const memBar = () => asciiBar(d() ? d()!.mem.usedPercent / 100 : 0)
  const cpuBar = () => asciiBar(d() ? d()!.cpuPercent / 100 : 0)
  return (
    <div class="home-rows">
      <div class="home-row">
        <span class="home-row-label">{props.copy.uptimeSite}</span>
        <span class="home-row-value">{d() ? fmtUptime(d()!.serverUptimeSec) : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.uptimeHost}</span>
        <span class="home-row-value">{d() ? fmtUptime(d()!.hostUptimeSec) : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.load}</span>
        <span class="home-row-value">
          {d() ? `${d()!.loadavg.one} / ${d()!.loadavg.five} / ${d()!.loadavg.fifteen}` : '--'}
        </span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.cpu}</span>
        <span class="home-row-meter">
          <span class="dbar-on">{cpuBar().on}</span>
          <span class="dbar-off">{cpuBar().off}</span>
        </span>
        <span class="home-row-pct">{d() ? `${d()!.cpuPercent}%` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.cores}</span>
        <span class="home-row-value">{d() ? `${d()!.cpuCount} (${d()!.cpuParallelism} Parallel)` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.model}</span>
        <span class="home-row-value">{d() ? d()!.cpuModel : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.mem}</span>
        <span class="home-row-value">{d() ? `${d()!.mem.usedMb}MB / ${d()!.mem.totalMb}MB` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.memUsed}</span>
        <span class="home-row-meter">
          <span class="dbar-on">{memBar().on}</span>
          <span class="dbar-off">{memBar().off}</span>
        </span>
        <span class="home-row-pct">{d() ? `${d()!.mem.usedPercent}%` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.activeNodes}</span>
        <span class="home-row-value">{d() ? d()!.activeNodes : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.nixos}</span>
        <span class="home-row-value">{d() ? (d()!.nixos.hash ?? 'unknown') : '--'}</span>
      </div>
    </div>
  )
}

function SystemBlock(props: { lang: Lang }) {
  const [sys, setSys] = createSignal<HomeSystem | null>(null)
  const [err, setErr] = createSignal(false)
  const [tick, setTick] = createSignal(Date.now())

  createEffect(() => {
    let alive = true
    let pending: number | undefined
    const load = () => {
      getHomeSystem()
        .then((data) => {
          if (!alive) return
          // Land the first fill on its own macrotask so the initial module
          // commits (system/github/production) don't stack into one long task.
          window.clearTimeout(pending)
          pending = window.setTimeout(() => {
            if (alive) {
              setSys(data)
              setErr(false)
            }
          }, 0)
        })
        .catch(() => {
          if (alive) setErr(true)
        })
    }
    scheduleFirstLoad(load)
    const iv = setInterval(load, 5000)
    const clock = setInterval(() => setTick(Date.now()), 1000)
    onCleanup(() => {
      alive = false
      window.clearTimeout(pending)
      clearInterval(iv)
      clearInterval(clock)
    })
  })

  return (
    <section class="home-block" data-crt-live="true" aria-label="System status">
      <HomeBlockTitle right={fmtClock(tick())}>system status</HomeBlockTitle>
      <Show when={err() && !sys()} fallback={<SystemRows data={sys} copy={systemCopy(props.lang)} />}>
        <ModuleOffline kind="system" lang={props.lang} />
      </Show>
    </section>
  )
}

// ── GitHub / activity ───────────────────────────────────────────

function NowPlayingBlock(props: { lang: Lang; navigate: HomeNavigate }) {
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
    // effects off (low-perf tiers) — it is cheap and expected alive.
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
      const hue = 268 + val * 52
      ctx.fillStyle = `hsl(${hue.toFixed(1)} 92% ${(54 + val * 14).toFixed(1)}%)`
      const bh = val * h
      ctx.fillRect(b * bw + 0.5, h - bh, Math.max(1, bw - 1.5), bh)
      ctx.globalAlpha = 0.9
      ctx.fillRect(b * bw + 0.5, h - bandPeaks[b] * h - 2, Math.max(1, bw - 1.5), 2)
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
            <button class="home-now-nominal" type="button" onClick={() => props.navigate(`/arts/music`)}>
              {'> start some music'}
            </button>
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

// ── Feed (news + blog) ─────────────────────────────────────────

function BlogFeedSkeleton() {
  return (
    <ul class="home-feed-list" aria-hidden="true">
      {Array.from({ length: 3 }, () => (
        <li>
          <span class="home-feed-ph">―――――――</span>
          <span class="home-feed-date">…</span>
        </li>
      ))}
    </ul>
  )
}

function FeedBlock(props: { lang: Lang; navigate: HomeNavigate }) {
  const news = () => getAllNewsPosts(props.lang).slice(0, 8)
  const blog = () => getAllBlogPosts(props.lang).slice(0, 8)

  return (
    <section class="home-block" aria-label="Feed">
      <HomeBlockTitle>feed</HomeBlockTitle>
      <Show when={news().length > 0}>
        <div class="home-feed-group">{'news'}</div>
        <ul class="home-feed-list">
          <For each={news()}>
            {(post) => (
              <li>
                <a
                  href={`/media-space/news/${post.slug}`}
                  onClick={(e) => props.navigate(`/media-space/news/${post.slug}`, e)}
                >
                  {post.title}
                </a>
                <span class="home-feed-date">{post.publishedAt}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="home-feed-group">{'blog'}</div>
      <Show when={blog().length > 0} fallback={<BlogFeedSkeleton />}>
        <ul class="home-feed-list">
          <For each={blog()}>
            {(post) => (
              <li>
                <a
                  href={`/media-space/blog/${post.slug}`}
                  onClick={(e) => props.navigate(`/media-space/blog/${post.slug}`, e)}
                >
                  {post.title}
                </a>
                <span class="home-feed-date">{post.publishedAt}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={news().length === 0 && blog().length === 0}>
        <pre class="home-ascii">feed empty</pre>
      </Show>
    </section>
  )
}

// ── Discography index ──────────────────────────────────────────

function DiscographyBlock(props: { lang: Lang; navigate: HomeNavigate }) {
  const releases = () => getAllReleases().filter((r) => !(r as ReleaseEntry & { hidden?: boolean }).hidden)

  return (
    <section class="home-block home-block-wide" aria-label="Discography">
      <HomeBlockTitle right={`${releases().length} release${releases().length === 1 ? '' : 's'}`}>
        discography
      </HomeBlockTitle>
      <Show when={releases().length > 0} fallback={<pre class="home-ascii">no releases yet</pre>}>
        <ul class="home-disk-list">
          <For each={releases()}>
            {(release) => (
              <li>
                <span class="home-disk-date">{release.releaseDate}</span>
                <span class="home-disk-type">{String(release.releaseType || 'album').toUpperCase()}</span>
                <a
                  href={`/arts/music/${release.slug}`}
                  onClick={(e) => props.navigate(`/arts/music/${release.slug}`, e)}
                >
                  {release.albumName}
                </a>
                <span class="home-disk-count">{release.tracks.length} trk</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  )
}

// ── Dotfiles / repos ─────────────────────────────────────────


const PROD_GROUP_LABELS: Record<string, string> = {
  bots: 'telegram / bots',
  combox: 'combox',
  minecraft: 'minecraft',
  media: 'media / dl',
  edge: 'edge / proxy',
  ai: 'ai',
  data: 'data',
}

const PROD_STATE_GLYPH: Record<ProductionService['state'], string> = {
  up: 'UP',
  down: 'DN',
  error: 'ERR',
}

type ProdCopy = { waiting: string; cached: string; unreachable: string }

function prodCopy(_lang: Lang): ProdCopy {
  return {
        waiting: 'waiting…',
        cached: 'cached',
        unreachable: 'production status unreachable',
      }
}

function ProdGroupRows(props: { groups: () => ProductionService[][] }) {
  return (
    <>
      <For each={props.groups()}>
        {(services) => {
          const group = services[0]?.group ?? '--'
          return (
            <>
              <div class="home-prod-group">{PROD_GROUP_LABELS[group] ?? group}</div>
              <For each={services}>
                {(s) => (
                  <div class={`home-prod-row home-prod-${s.state}`}>
                    <span class="home-prod-status">{PROD_STATE_GLYPH[s.state]}</span>
                    <span class="home-prod-name">{s.name}</span>
                    <span class="home-prod-uptime">{s.state === 'up' ? fmtUptime(s.uptimeSec) : '--'}</span>
                  </div>
                )}
              </For>
            </>
          )
        }}
      </For>
    </>
  )
}

// Placeholder rows matching the usual production layout (group headers + per-group
// service counts) so the populated table swaps in-place without reflowing the
// grid.  A service added/removed shifts the section by a single row at most.
const PROD_SKELETON_GROUPS: readonly (readonly [string, number])[] = [
  ['telegram / bots', 8],
  ['combox', 9],
  ['minecraft', 3],
  ['media / dl', 2],
  ['edge / proxy', 4],
  ['data', 1],
  ['radio', 2],
]

function ProductionSkeleton() {
  return (
    <div class="home-prod" data-crt-live="true" aria-hidden="true">
      <For each={PROD_SKELETON_GROUPS}>
        {([label, rows]) => (
          <>
            <div class="home-prod-group">{label}</div>
            <For each={Array.from({ length: rows })}>
              {() => (
                <div class="home-prod-row home-prod-up">
                  <span class="home-prod-status">UP</span>
                  <span class="home-prod-name home-feed-ph">――――――――――</span>
                  <span class="home-prod-uptime">――――</span>
                </div>
              )}
            </For>
          </>
        )}
      </For>
    </div>
  )
}

function ProductionStatusBlock(props: { lang: Lang }) {
  const [data, setData] = createSignal<ProductionStatus | null>(null)
  const [err, setErr] = createSignal(false)
  let consecutiveFailures = 0

  createEffect(() => {
    let alive = true
    const load = () => {
      getHomeProduction()
        .then((d) => {
          if (!alive) return
          setData(d)
          setErr(false)
          consecutiveFailures = 0
        })
        .catch(() => {
          if (!alive) return
          consecutiveFailures += 1
          if (consecutiveFailures >= 3) setErr(true)
        })
    }
    scheduleFirstLoad(load)
    const iv = setInterval(load, 10_000)
    onCleanup(() => {
      alive = false
      clearInterval(iv)
    })
  })

  const copy = () => prodCopy(props.lang)

  const services = createMemo(() => (data()?.services ?? []).filter((s) => s.group !== 'ai'))

  const groups = createMemo(() => {
    const out: ProductionService[][] = []
    for (const s of services()) {
      const tail = out[out.length - 1]
      if (!tail || tail[0].group !== s.group) out.push([s])
      else tail.push(s)
    }
    return out
  })

  const stats = createMemo(() => {
    const rows = services()
    const up = rows.filter((s) => s.state === 'up').length
    return { up, total: rows.length }
  })

  return (
    <section class="home-block" aria-label="Production status">
      <HomeBlockTitle
        right={data()?.stale ? copy().cached : stats().total ? `${stats().up}/${stats().total} up` : undefined}
      >
        production / status
      </HomeBlockTitle>
      <Show
        when={err() && !data()}
        fallback={
          <Show when={data()} fallback={<ProductionSkeleton />}>
            <div class="home-prod" data-crt-live="true">
              <ProdGroupRows groups={groups} />
            </div>
          </Show>
        }
      >
        <ModuleOffline kind="production" lang={props.lang} />
      </Show>
    </section>
  )
}

// ── Page ───────────────────────────────────────────────────────

export function HomePage(props: { lang: Lang; navigate: HomeNavigate }) {
  return (
    <div class="home-page">
      <h1 class="sr-only">home</h1>
      <BioSections
        lang={props.lang}
        afterIntro={
          <div class="home-top-row">
            <SystemBlock lang={props.lang} />
            <NowPlayingBlock lang={props.lang} navigate={props.navigate} />
          </div>
        }
        afterMusic={<DiscographyBlock lang={props.lang} navigate={props.navigate} />}
      />
      <div class="home-bottom-row">
        <FeedBlock lang={props.lang} navigate={props.navigate} />
        <ProductionStatusBlock lang={props.lang} />
      </div>
      <SpecialSections lang={props.lang} showProfile={false} />
    </div>
  )
}
