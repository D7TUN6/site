import { createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js'
import { buildHeadCycle, NEUTRAL } from './playhead-cycle'

type PlayheadShipProps = {
  progress: () => number
  active: () => boolean
  collection?: () => string | undefined
}

const HEAD_SRC = '/media/image/logos/head.png'
const EXETHYL_SRC = '/media/image/logos/exethyl.png'
// Same acid-pink recolor as the flying analogue cassette on the music page.
const ACID_STYLE = 'sepia(1) saturate(3.2) hue-rotate(285deg) brightness(1.08) contrast(1.05)'

export function PlayheadShip(props: PlayheadShipProps) {
  let rootRef: HTMLSpanElement | undefined
  let spriteRef: HTMLSpanElement | undefined
  const [trackWidth, setTrackWidth] = createSignal(0)
  const [spriteWidth, setSpriteWidth] = createSignal(48)
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let cycleTimer: number | null = null
  let animation: Animation | null = null

  function clearCycle() {
    if (cycleTimer === null) return
    window.clearTimeout(cycleTimer)
    cycleTimer = null
  }

  function resetSprite() {
    if (!spriteRef) return
    // Drop every fill-forwards animation before removing the inline override so
    // a finished segment can never pin the sprite at its last keyframe.
    for (const entry of spriteRef.getAnimations()) entry.cancel()
    spriteRef.style.transform = ''
  }

  function stopIdle() {
    clearCycle()
    if (animation) {
      animation.cancel()
      animation = null
    }
  }

  function isNeutralTransform(transform: string): boolean {
    return (
      !transform ||
      transform === 'none' ||
      transform === NEUTRAL ||
      /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(transform)
    )
  }

  function settle() {
    if (!spriteRef) return
    const current = reduceMotion ? '' : getComputedStyle(spriteRef).transform
    stopIdle()
    if (isNeutralTransform(current)) {
      resetSprite()
      return
    }
    const settleAnim = spriteRef.animate([{ transform: current }, { transform: NEUTRAL }], {
      duration: 200,
      easing: 'ease-in-out',
      fill: 'forwards',
    })
    animation = settleAnim
    settleAnim.addEventListener(
      'finish',
      () => {
        if (animation !== settleAnim) return
        animation = null
        resetSprite()
      },
      { once: true },
    )
  }

  function runCycle() {
    cycleTimer = null
    if (!spriteRef || reduceMotion || !props.active()) {
      if (!reduceMotion) resetSprite()
      return
    }
    const cycle = buildHeadCycle()
    stopIdle()
    resetSprite()
    const cycleAnim = spriteRef.animate(cycle.keyframes, { duration: cycle.duration, fill: 'forwards' })
    animation = cycleAnim
    cycleTimer = window.setTimeout(() => {
      cycleTimer = null
      if (props.active()) runCycle()
      else settle()
    }, cycle.duration + cycle.pause)
  }

  createEffect(() => {
    // Always restart from a clean slate on the false -> true edge; relying on
    // stale timer/animation references was what left the ship parked mid-lift.
    if (props.active()) runCycle()
    else settle()
  })

  onMount(() => {
    if (!rootRef || !spriteRef) return
    setSpriteWidth(spriteRef.offsetWidth || 48)
    const track = rootRef.parentElement
    if (!track) return
    const measure = () => setTrackWidth(track.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(track)
    onCleanup(() => observer.disconnect())
  })

  onCleanup(() => {
    stopIdle()
    resetSprite()
  })

  const shipSrc = createMemo(() => (props.collection?.() === 'exethyl' ? EXETHYL_SRC : HEAD_SRC))
  // Analogue playback: the cassette randomly pixelates 1x/2x/3x and back.
  const [pixFactor, setPixFactor] = createSignal(1)
  createEffect(() => {
    const analogue = props.collection?.() === 'analogue'
    if (!analogue || !props.active()) {
      setPixFactor(1)
      return
    }
    const timer = window.setInterval(() => {
      setPixFactor((prev) => {
        const options = [1, 2, 3].filter((n) => n !== prev)
        return options[Math.floor(Math.random() * options.length)]
      })
    }, 900)
    onCleanup(() => window.clearInterval(timer))
  })
  const shipStyle = createMemo(() =>
    props.collection?.() === 'analogue' ? { filter: ACID_STYLE } : undefined,
  )

  // Canvas pixelation: CSS transform scaling gets smoothed by the
  // compositor, so downscale/upscale through an offscreen canvas with
  // smoothing off (same technique as the flying logos).
  let canvasRef: HTMLCanvasElement | undefined
  let smallCanvas: HTMLCanvasElement | null = null
  const [srcImg, setSrcImg] = createSignal<HTMLImageElement | null>(null)
  createEffect(() => {
    const src = shipSrc()
    const img = new Image()
    img.onload = () => setSrcImg(img)
    img.src = src
    if (img.complete && img.naturalWidth > 0) setSrcImg(img)
  })
  createEffect(() => {
    const img = srcImg()
    const f = props.collection?.() === 'analogue' ? pixFactor() : 1
    if (!img || !canvasRef) return
    const ctx = canvasRef.getContext('2d')
    if (!ctx) return
    if (!smallCanvas) smallCanvas = document.createElement('canvas')
    const sw = Math.max(1, Math.round(48 / f))
    const sh = Math.max(1, Math.round(32 / f))
    smallCanvas.width = sw
    smallCanvas.height = sh
    const sctx = smallCanvas.getContext('2d')
    if (!sctx) return
    sctx.clearRect(0, 0, sw, sh)
    sctx.imageSmoothingEnabled = false
    sctx.drawImage(img, 0, 0, sw, sh)
    ctx.clearRect(0, 0, 48, 32)
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(smallCanvas, 0, 0, 48, 32)
  })

  function offsetX(): number {
    const width = trackWidth()
    if (width <= 0) return 0
    const ratio = Math.max(0, Math.min(1, props.progress() / 100))
    return ratio * width - spriteWidth() / 2
  }

  return (
    <span ref={rootRef} class="now-playing-head" style={`transform:translateX(${offsetX()}px)`} aria-hidden="true">
      <span ref={spriteRef} class="now-playing-head-sprite">
        <canvas ref={canvasRef} width={48} height={32} style={shipStyle()} />
      </span>
    </span>
  )
}
