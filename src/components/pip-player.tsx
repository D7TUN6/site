import { Show, createSignal, onCleanup, onMount, untrack } from 'solid-js'
import { Pause, Play, Volume2, VolumeX, X } from 'lucide-solid'
import type Hls from 'hls.js'
import { closePip, pipSession, type PipSession } from '@/lib/pip-player'
import { getHls } from '@/lib/hls-full-loader'

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const s = Math.floor(seconds % 60)
  if (seconds >= 3600) {
    const h = Math.floor(seconds / 3600)
    const m = Math.floor((seconds % 3600) / 60)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${Math.floor(seconds / 60)}:${String(s).padStart(2, '0')}`
}

function clampPosition(x: number, y: number, el: HTMLElement): { x: number; y: number } {
  const margin = 8
  const maxX = Math.max(margin, window.innerWidth - el.offsetWidth - margin)
  const maxY = Math.max(margin, window.innerHeight - el.offsetHeight - margin)
  return {
    x: Math.min(Math.max(margin, x), maxX),
    y: Math.min(Math.max(margin, y), maxY),
  }
}

function PipWindow(props: { session: PipSession }) {
  let rootRef: HTMLDivElement | undefined
  let videoRef: HTMLVideoElement | undefined
  let hlsInstance: Hls | null = null
  const [playing, setPlaying] = createSignal(false)
  const [muted, setMuted] = createSignal(false)
  const [currentTime, setCurrentTime] = createSignal(untrack(() => props.session.startAt || 0))
  const [duration, setDuration] = createSignal(0)
  const [pos, setPos] = createSignal<{ x: number; y: number } | null>(null)
  const [dragging, setDragging] = createSignal(false)
  let dragOffset: { x: number; y: number; pointerId: number } | null = null

  function stopPlayback() {
    if (hlsInstance) {
      try {
        hlsInstance.destroy()
      } catch {
        /* already torn down */
      }
      hlsInstance = null
    }
    if (videoRef) {
      try {
        videoRef.pause()
        videoRef.removeAttribute('src')
        videoRef.load()
      } catch {
        /* element already detached */
      }
    }
  }

  onMount(() => {
    if (rootRef) setPos(clampPosition(window.innerWidth - rootRef.offsetWidth - 14, window.innerHeight - rootRef.offsetHeight - 88, rootRef))

    const video = videoRef
    if (!video) return
    video.muted = false
    setMuted(false)
    try {
      video.volume = Math.max(0, Math.min(1, parseFloat(localStorage.getItem('video-volume') || '') || 1))
    } catch {
      video.volume = 1
    }

    const seekAndPlay = () => {
      try {
        if (props.session.startAt > 0) video.currentTime = props.session.startAt
      } catch {
        /* ignore */
      }
      setCurrentTime(video.currentTime || props.session.startAt || 0)
      video.play().catch(() => setPlaying(false))
    }

    if (/mpegurl|m3u8/i.test(props.session.type) || /\.m3u8(\?|$)/i.test(props.session.src)) {
      getHls()
        .then((hlsCtor) => {
          if (!videoRef) return
          if (hlsCtor.isSupported()) {
            hlsInstance = new hlsCtor({ enableWorker: true, lowLatencyMode: false })
            hlsInstance.loadSource(props.session.src)
            hlsInstance.attachMedia(videoRef)
            hlsInstance.on(hlsCtor.Events.MANIFEST_PARSED, seekAndPlay)
          } else {
            videoRef.src = props.session.src
            videoRef.addEventListener('loadedmetadata', seekAndPlay, { once: true })
            videoRef.load()
          }
        })
        .catch(() => {
          if (!videoRef) return
          videoRef.src = props.session.src
          videoRef.load()
        })
    } else {
      video.src = props.session.src
      video.addEventListener('loadedmetadata', seekAndPlay, { once: true })
      video.load()
      video.play().catch(() => {
        // Autoplay may be refused; keep the element ready for a click.
      })
    }

    const onResize = () => {
      if (rootRef && pos()) setPos(clampPosition(pos()!.x, pos()!.y, rootRef))
    }
    window.addEventListener('resize', onResize)
    onCleanup(() => window.removeEventListener('resize', onResize))
  })

  onCleanup(() => {
    stopPlayback()
  })

  function togglePlay() {
    const video = videoRef
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  function toggleMute() {
    const video = videoRef
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  function onSeekDown(event: PointerEvent) {
    const target = event.currentTarget as HTMLElement
    const video = videoRef
    if (!video) return
    try {
      target.setPointerCapture(event.pointerId)
    } catch {
      /* pointer capture optional */
    }
    const apply = (clientX: number) => {
      const rect = target.getBoundingClientRect()
      if (rect.width <= 0 || !Number.isFinite(video.duration)) return
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      video.currentTime = ratio * video.duration
      setCurrentTime(video.currentTime)
    }
    apply(event.clientX)
    const move = (e: PointerEvent) => apply(e.clientX)
    const up = (e: PointerEvent) => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
      try {
        target.releasePointerCapture(e.pointerId)
      } catch {
        /* ignore */
      }
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
  }

  function onHeadPointerDown(event: PointerEvent) {
    if (event.button !== undefined && event.button !== 0) return
    if ((event.target as HTMLElement | null)?.closest('button')) return
    const root = rootRef
    if (!root) return
    const rect = root.getBoundingClientRect()
    dragOffset = { x: event.clientX - rect.left, y: event.clientY - rect.top, pointerId: event.pointerId }
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    } catch {
      /* optional */
    }
    setDragging(true)
    setPos({ x: rect.left, y: rect.top })
    event.preventDefault()
  }

  function onHeadPointerMove(event: PointerEvent) {
    if (!dragOffset || !rootRef) return
    setPos(clampPosition(event.clientX - dragOffset.x, event.clientY - dragOffset.y, rootRef))
  }

  function onHeadPointerUp(event: PointerEvent) {
    if (!dragOffset) return
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    dragOffset = null
    setDragging(false)
  }

  function progressPct(): number {
    const dur = duration()
    if (!dur || !Number.isFinite(dur) || dur <= 0) return 0
    return Math.max(0, Math.min(100, (currentTime() / dur) * 100))
  }

  return (
    <div
      ref={rootRef}
      class={`site-pip${dragging() ? ' site-pip--dragging' : ''}`}
      style={pos() ? { left: `${pos()!.x}px`, top: `${pos()!.y}px`, right: 'auto', bottom: 'auto' } : undefined}
      role="region"
      aria-label={`picture in picture: ${props.session.title}`}
    >
      <div
        class="site-pip-head"
        onPointerDown={onHeadPointerDown}
        onPointerMove={onHeadPointerMove}
        onPointerUp={onHeadPointerUp}
        onPointerCancel={onHeadPointerUp}
      >
        <span class="site-pip-label">pip</span>
        <span class="site-pip-title" title={props.session.title}>
          {props.session.title}
        </span>
        <button type="button" class="site-pip-btn" onClick={togglePlay} aria-label={playing() ? 'Pause' : 'Play'}>
          {playing() ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
        <button type="button" class="site-pip-btn" onClick={() => closePip()} aria-label="Close picture in picture">
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div class="site-pip-body" onClick={togglePlay}>
        <video
          ref={videoRef}
          class="site-pip-video"
          poster={props.session.poster}
          playsinline
          webkit-playsinline
          x5-playsinline
          preload="auto"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
          onEnded={() => setPlaying(false)}
        />
      </div>
      <div class="site-pip-bar">
        <div
          class="site-pip-seek"
          role="slider"
          tabIndex={0}
          aria-label="Video position"
          aria-valuemin={0}
          aria-valuemax={Math.max(duration(), 1)}
          aria-valuenow={Math.floor(currentTime())}
          onPointerDown={onSeekDown}
        >
          <span class="site-pip-seek-fill" style={`--progress:${progressPct()}%`} />
        </div>
        <span class="site-pip-time">
          {fmtTime(currentTime())} / {fmtTime(duration())}
        </span>
        <button type="button" class="site-pip-btn" onClick={toggleMute} aria-label={muted() ? 'Unmute' : 'Mute'}>
          {muted() ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
        </button>
      </div>
    </div>
  )
}

export function PipPlayer() {
  return (
    <Show when={pipSession()} keyed>
      {(session) => <PipWindow session={session} />}
    </Show>
  )
}
