import { Show, createSignal, onCleanup, onMount, untrack } from 'solid-js'
import { Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-solid'
import type Hls from 'hls.js'
import { closePip, pipSession, reportPipProgress, type PipSession } from '@/lib/pip-player'
import { getHls } from '@/lib/hls-full-loader'
import { Slider } from '@/components/ui/slider'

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

const SEEK_STEP = 10
const MIN_W = 220
const MIN_H = 140
const SIZE_KEY = 'pip-size'

function clampPosition(x: number, y: number, el: HTMLElement): { x: number; y: number } {
  const margin = 8
  const maxX = Math.max(margin, window.innerWidth - el.offsetWidth - margin)
  const maxY = Math.max(margin, window.innerHeight - el.offsetHeight - margin)
  return {
    x: Math.min(Math.max(margin, x), maxX),
    y: Math.min(Math.max(margin, y), maxY),
  }
}

function loadSize(): { w: number; h: number } | null {
  try {
    const raw = localStorage.getItem(SIZE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (Number.isFinite(parsed?.w) && Number.isFinite(parsed?.h)) return { w: parsed.w, h: parsed.h }
  } catch {
    /* ignore */
  }
  return null
}

function PipWindow(props: { session: PipSession; navigate: (href: string, event?: MouseEvent) => void }) {
  let rootRef: HTMLDivElement | undefined
  let videoRef: HTMLVideoElement | undefined
  let hlsInstance: Hls | null = null
  const [playing, setPlaying] = createSignal(false)
  const [muted, setMuted] = createSignal(false)
  const [volume, setVolume] = createSignal(1)
  const [volumeOpen, setVolumeOpen] = createSignal(false)
  let volumeTimer = 0
  const [currentTime, setCurrentTime] = createSignal(untrack(() => props.session.startAt || 0))
  const [duration, setDuration] = createSignal(0)
  const [pos, setPos] = createSignal<{ x: number; y: number } | null>(null)
  const [size, setSize] = createSignal<{ w: number; h: number } | null>(loadSize())
  const [dragging, setDragging] = createSignal(false)
  let dragOffset: { x: number; y: number; pointerId: number } | null = null
  let resize: { mode: 'e' | 's' | 'se'; x: number; y: number; w: number; h: number; ratio: number } | null = null

  function stopPlayback() {
    if (videoRef) reportPipProgress(videoRef.currentTime || 0, !videoRef.paused)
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
    setVolume(video.volume)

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
    if (volumeTimer) clearTimeout(volumeTimer)
    stopPlayback()
  })

  const showVolume = () => {
    setVolumeOpen(true)
    if (volumeTimer) clearTimeout(volumeTimer)
    volumeTimer = window.setTimeout(() => setVolumeOpen(false), 2600)
  }
  const hideVolumeSoon = () => {
    if (volumeTimer) clearTimeout(volumeTimer)
    volumeTimer = window.setTimeout(() => setVolumeOpen(false), 350)
  }

  function togglePlay() {
    const video = videoRef
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  function seekBy(delta: number) {
    const video = videoRef
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + delta))
    setCurrentTime(video.currentTime)
  }

  function toggleMute() {
    const video = videoRef
    if (!video) return
    video.muted = !video.muted
    setMuted(video.muted)
  }

  function onVolumeChange(value: number) {
    const video = videoRef
    if (!video) return
    const next = Math.max(0, Math.min(1, value))
    video.volume = next
    setVolume(next)
    if (next > 0 && video.muted) {
      video.muted = false
      setMuted(false)
    }
    try {
      localStorage.setItem('video-volume', String(next))
    } catch {
      /* ignore */
    }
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

  function onResizeDown(mode: 'e' | 's' | 'se') {
    return (event: PointerEvent) => {
      const root = rootRef
      if (!root) return
      const rect = root.getBoundingClientRect()
      resize = { mode, x: event.clientX, y: event.clientY, w: rect.width, h: rect.height, ratio: rect.width / Math.max(1, rect.height) }
      try {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      } catch {
        /* optional */
      }
      event.preventDefault()
      event.stopPropagation()
    }
  }

  function onResizeMove(event: PointerEvent) {
    if (!resize) return
    const dx = event.clientX - resize.x
    const dy = event.clientY - resize.y
    const maxW = Math.max(MIN_W, window.innerWidth - (pos()?.x ?? 8) - 8)
    const maxH = Math.max(MIN_H, window.innerHeight - (pos()?.y ?? 8) - 8)
    let w = resize.w
    let h = resize.h
    if (resize.mode === 'e') {
      w = resize.w + dx
    } else if (resize.mode === 's') {
      h = resize.h + dy
    } else {
      // Corner: keep the aspect ratio, driven by the larger relative delta.
      w = Math.abs(dx) >= Math.abs(dy * resize.ratio) ? resize.w + dx : (resize.h + dy) * resize.ratio
      w = Math.min(w, maxW, maxH * resize.ratio)
      h = w / resize.ratio
    }
    w = Math.max(MIN_W, Math.min(maxW, w))
    h = Math.max(MIN_H, Math.min(maxH, h))
    setSize({ w, h })
  }

  function onResizeUp(event: PointerEvent) {
    if (!resize) return
    resize = null
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId)
    } catch {
      /* ignore */
    }
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify(size()))
    } catch {
      /* ignore */
    }
  }

  function progressPct(): number {
    const dur = duration()
    if (!dur || !Number.isFinite(dur) || dur <= 0) return 0
    return Math.max(0, Math.min(100, (currentTime() / dur) * 100))
  }

  const openInTab = () => {
    if (!props.session.href) return
    props.navigate(props.session.href)
  }

  return (
    <div
      ref={rootRef}
      class={`site-pip${dragging() ? ' site-pip--dragging' : ''}`}
      style={{
        '--pip-x': pos() ? `${pos()!.x}px` : 'auto',
        '--pip-y': pos() ? `${pos()!.y}px` : 'auto',
        '--pip-right': pos() ? 'auto' : '14px',
        '--pip-bottom': pos() ? 'auto' : '70px',
        '--pip-w': size() ? `${size()!.w}px` : 'clamp(230px, 28vw, 400px)',
        '--pip-h': size() ? `${size()!.h}px` : 'auto',
      } as Record<string, string>}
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
        <button type="button" class="site-pip-btn" onClick={() => closePip()} aria-label="Close picture in picture">
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div class="site-pip-body" onClick={openInTab}>
        <video
          ref={videoRef}
          class="site-pip-video"
          poster={props.session.poster}
          playsinline
          webkit-playsinline
          x5-playsinline
          preload="auto"
          disablepictureinpicture
          onPlay={() => {
            setPlaying(true)
            if (videoRef) reportPipProgress(videoRef.currentTime, true)
          }}
          onPause={() => {
            setPlaying(false)
            if (videoRef) reportPipProgress(videoRef.currentTime, false)
          }}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime || 0)
            reportPipProgress(e.currentTarget.currentTime || 0, !e.currentTarget.paused)
          }}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
          onEnded={() => setPlaying(false)}
        />
      </div>
      <div class="site-pip-bar">
        <button type="button" class="site-pip-btn" onClick={() => seekBy(-SEEK_STEP)} aria-label="Back 10 seconds">
          <SkipBack size={15} aria-hidden="true" />
        </button>
        <button type="button" class="site-pip-btn" onClick={togglePlay} aria-label={playing() ? 'Pause' : 'Play'}>
          {playing() ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
        <button type="button" class="site-pip-btn" onClick={() => seekBy(SEEK_STEP)} aria-label="Forward 10 seconds">
          <SkipForward size={15} aria-hidden="true" />
        </button>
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
        <div
          class={`site-pip-volume${volumeOpen() ? ' is-open' : ''}`}
          onPointerEnter={showVolume}
          onPointerMove={() => {
            if (!volumeOpen()) showVolume()
          }}
          onPointerLeave={hideVolumeSoon}
          onFocusIn={showVolume}
          onFocusOut={hideVolumeSoon}
        >
          <button type="button" class="site-pip-btn" onClick={toggleMute} aria-label={muted() ? 'Unmute' : 'Mute'}>
            {muted() ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
          </button>
          <Slider
            vertical
            class="now-playing-volume-slider site-pip-volume-slider"
            min={0}
            max={1}
            step={0.05}
            value={muted() ? 0 : volume()}
            ariaLabel="Volume"
            onChange={(value: number) => {
              onVolumeChange(value)
              showVolume()
            }}
          />
        </div>
      </div>
      <span
        class="site-pip-resize site-pip-resize-e"
        onPointerDown={onResizeDown('e')}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
      />
      <span
        class="site-pip-resize site-pip-resize-s"
        onPointerDown={onResizeDown('s')}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
      />
      <span
        class="site-pip-resize site-pip-resize-se"
        onPointerDown={onResizeDown('se')}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeUp}
        onPointerCancel={onResizeUp}
      />
    </div>
  )
}

export function PipPlayer(props: { navigate: (href: string, event?: MouseEvent) => void }) {
  return (
    <Show when={pipSession()} keyed>
      {(session) => <PipWindow session={session} navigate={props.navigate} />}
    </Show>
  )
}
