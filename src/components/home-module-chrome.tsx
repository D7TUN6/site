import { Show, createSignal, onCleanup, onMount } from 'solid-js'
import type { Lang } from '@/types/content'
import { ProductionSkeleton, SystemRows, systemCopy } from './pages/home'

export function HomeBlockTitle(props: { children: string; right?: string }) {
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

const OFFLINE_PALETTE = [
  'var(--accent-hot)',
  'var(--accent-color)',
  'var(--ok-color)',
  'var(--warning-color)',
  'var(--danger-color)',
  'var(--text-color)',
] as const

export type OfflineKind = 'system' | 'github' | 'production' | 'now-listening'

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

export function ModuleOffline(props: { kind: OfflineKind; lang: Lang; label?: string; sleepingCat?: boolean }) {
  const [catFrame, setCatFrame] = createSignal(0)
  let catTimer: number | undefined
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
    if (props.sleepingCat && !reduced) {
      // Two frames per second: 1 - 2 - 1 - 2 forever.
      catTimer = window.setInterval(() => setCatFrame((f) => (f === 0 ? 1 : 0)), 500)
    }
    onCleanup(() => {
      stop()
      if (catTimer !== undefined) window.clearInterval(catTimer)
      io?.disconnect()
      ro?.disconnect()
      logo.removeEventListener('click', onClick)
    })
  })

  const label = () => props.label ?? '[module offline...]'

  return (
    <div class="home-offline" role="status" aria-label={label()}>
      <Show when={props.kind !== 'now-listening'}>
        <div class="home-offline-ghost" aria-hidden="true">
          <OfflineGhost kind={props.kind} lang={props.lang} />
        </div>
      </Show>
      <div class="home-offline-label" aria-hidden="true">
        {label()}
      </div>
      <Show when={props.sleepingCat}>
        <img
          class="home-offline-cat"
          src={`/media/image/oneko-sleep-${catFrame()}.png`}
          width="32"
          height="32"
          alt=""
          aria-hidden="true"
        />
      </Show>
      <div class="home-offline-stage" aria-hidden="true" ref={stage}>
        <div class="home-offline-dvd" ref={logo} title="DVD">
          <DvdMark />
        </div>
      </div>
    </div>
  )
}
