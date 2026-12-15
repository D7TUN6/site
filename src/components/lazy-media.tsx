import { Show, createSignal, onCleanup, onMount } from 'solid-js'

/**
 * One IntersectionObserver for every LazyMedia instance. Creating ~75
 * separate observers during hydration serialized a big chunk of work into a
 * single long task; a single shared observer keeps behaviour identical (the
 * 300px root margin covers the 200px/300px per-instance margins call sites
 * use; interacting a little earlier for 200px elements is harmless).
 */
const sharedTargets = new Map<Element, (intersecting: boolean) => void>()
let sharedObserver: IntersectionObserver | undefined

function scheduleIdle(fn: () => void) {
  if (typeof requestIdleCallback === 'function') {
    requestIdleCallback(fn, { timeout: 400 })
  } else {
    window.setTimeout(fn, 0)
  }
}

function observeShared(el: Element, onIntersect: (intersecting: boolean) => void) {
  sharedTargets.set(el, onIntersect)
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          sharedTargets.get(entry.target)?.(entry.isIntersecting)
        }
      },
      { rootMargin: '300px' },
    )
  }
  sharedObserver.observe(el)
}

function unobserveShared(el: Element) {
  sharedTargets.delete(el)
  sharedObserver?.unobserve(el)
}

type LazyMediaProps = {
  src: string
  alt: string
  width: number
  height: number
  class?: string
  href?: string
  title?: string
  /** Optional video file served instead of the (usually animated) GIF. The
      original `src` GIF is only used as a fallback image for browsers that
      cannot play MP4 (detected at runtime); the `poster` shows otherwise. */
  videoSrc?: string
  poster?: string
  /** ms offscreen before unloading (default 8000) */
  unloadDelay?: number
  /** px around viewport to keep loaded (default 200) */
  margin?: number
}

/**
 * Media element that unloads its source after being offscreen for a while
 * (saving bandwidth / decode time for animated GIFs and 88×31 badges) and
 * instantly re-preloads when the user scrolls near it.  The element keeps its
 * width/height so the layout never shifts.
 *
 * When `videoSrc` is provided, a muted looping `<video>` is rendered and
 * playback is started/stopped by the same viewport observer, while browsers
 * without MP4 support fall back to the plain `src` GIF.
 */
export function LazyMedia(props: LazyMediaProps) {
  const [loaded, setLoaded] = createSignal(true)
  // null = not yet measured (SSR/prerender + pre-mount: render NO fallback).
  // The GIF fallback must never be fetched on browsers that can play the MP4:
  // a nested <img> inside <video> is parsed-and-fetched by Chromium even while
  // the video is fully usable, which dragged 14 multi-MB GIFs into the payload.
  const [mp4Supported, setMp4Supported] = createSignal<boolean | null>(null)
  let elementRef: HTMLImageElement | HTMLVideoElement | undefined
  let videoRef: HTMLVideoElement | undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  const isVideo = () => Boolean(props.videoSrc)

  function scheduleUnload() {
    clearTimer()
    timer = setTimeout(() => {
      setLoaded(false)
      if (videoRef) videoRef.pause()
    }, props.unloadDelay ?? 8000)
  }

  function clearTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function preload() {
    if (!loaded()) setLoaded(true)
    clearTimer()
    if (videoRef) {
      try {
        void videoRef.play()
      } catch {
        // autoplay may be blocked before the user has interacted; unload will
        // be re-armed when the element leaves the viewport
      }
    }
  }

  // Setup is deferred out of the bootstrap/hydration task: ~75 instances each
  // registering with the observer (and answering sync canPlayType probes) is
  // cheap spread over idle, and every media element sits far below the first
  // viewport anyway.
  onMount(() => {
    const setup = () => {
      const handle = (ok: boolean) => {
        if (ok) preload()
        else scheduleUnload()
      }
      if (isVideo() && videoRef) {
        const supported = videoRef.canPlayType ? videoRef.canPlayType('video/mp4') : ''
        setMp4Supported(Boolean(supported))
        observeShared(videoRef, handle)
      } else if (elementRef) {
        observeShared(elementRef, handle)
      }
    }
    scheduleIdle(setup)
  })

  onCleanup(() => {
    clearTimer()
    const t = (isVideo() && videoRef) || elementRef
    if (t) unobserveShared(t)
  })

  const source = () =>
    props.videoSrc ? (
      <video
        ref={(el) => {
          videoRef = el
        }}
        class={props.class}
        muted
        loop
        playsinline
        // No `autoplay`: it makes Chrome fetch+decode every video at page load
        // even far below the fold. Playback starts from the IntersectionObserver
        // (`preload()`) when the element approaches the viewport.
        preload="none"
        width={props.width}
        height={props.height}
        poster={props.poster ?? props.src}
        aria-hidden={props.title ? undefined : true}
        onPlaying={(e) => e.currentTarget.classList.add('loaded')}
        onPause={(e) => e.currentTarget.classList.remove('loaded')}
      >
        {loaded() && <source src={props.videoSrc} type="video/mp4" />}
        <Show when={loaded() && mp4Supported() === false}>
          <img src={props.src} alt={props.alt} width={props.width} height={props.height} />
        </Show>
      </video>
    ) : (
      <img
        ref={(el) => {
          elementRef = el
        }}
        class={props.class}
        src={loaded() ? props.src : ''}
        alt={props.alt}
        width={props.width}
        height={props.height}
        loading="lazy"
        onLoad={(e) => e.currentTarget.classList.add('loaded')}
      />
    )

  return (
    <Show when={props.href} fallback={source()}>
      <a href={props.href} target="_blank" rel="noreferrer noopener" title={props.title}>
        {source()}
      </a>
    </Show>
  )
}
