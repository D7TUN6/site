import { For, Show, createSignal, onCleanup, onMount } from 'solid-js'
import { Portal } from 'solid-js/web'
import type { Lang } from '@/types/content'

// DVD-standby screensaver logos on the music page: two supplied marks
// (analogue cassette, exethyl) flying and bouncing off the viewport edges
// and off real page elements (buttons, links, inputs, text blocks, cards),
// but never off the page background itself or the empty-state placeholder.
// Clicking one opens its hidden collection page. Motion pauses per item on
// hover/focus, stops entirely under prefers-reduced-motion or the site
// effects-off setting (the static row below is also the SSR/no-JS
// fallback, so hydration always matches).
//
// Flight model (kept deliberately simple and continuous):
// - constant cruise velocity with gentle wander steering (curved paths,
//   no straight edge-to-edge ping-pong, reflection jitter on edge hits)
// - fixed collision hitbox (65% of the sprite) so the cassette fits the
//   32px side channel right of the filter row
// - periodic one-shot aims at the nearest navbar button (velocity only,
//   no persistent homing; a blocked aim bounces off and the logo flies on)
// - logos live inside the music section (absolute in document flow):
//   scrolling carries them with the section, never freezing or
//   teleporting them; deep overlaps turn the logo around instead of
//   pushing it out
// - logos can be grabbed and thrown: release velocity becomes the new
//   flight velocity (wander then relaxes it back to cruise speed)
// Hits spin and squish the logos (springy squash/shear), a travelling wave
// distorts their bodies, and repeated hits pixelate them along a
// triangular hill curve that depixelizes back to crisp.

type FlyItem = {
  kind: 'analogue' | 'exethyl' | 'unreleases'
  img: string
  alt: string
  w: number
  h: number
  vx: number
  vy: number
  noDegrade?: boolean
}

const ITEMS: FlyItem[] = [
  { kind: 'analogue', img: '/media/image/logos/head.png', alt: 'analogue', w: 48, h: 32, vx: 170, vy: 105 },
  { kind: 'exethyl', img: '/media/image/logos/exethyl.png', alt: 'exethyl', w: 32, h: 32, vx: -190, vy: 130, noDegrade: true },
  {
    kind: 'unreleases',
    img: '/media/image/logos/head.png',
    alt: 'unreleases',
    w: 48,
    h: 32,
    vx: -120,
    vy: -170,
    noDegrade: true,
  },
]

// Obstacles used for spawning include every interactive control so a logo
// never materialises on top of a button/filter.
const SPAWN_SOLID_SELECTOR = [
  'a', 'button', 'input', 'select', 'textarea', 'label', 'img',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', '.release-card',
  '.now-playing-bar', '.visualizer-module', '.my-arts-top', '.controls',
  '.home-now-controls', '.now-playing-fullscreen', '.audio-settings-panel',
].join(', ')
// Flight collisions only use stable page content. Fixed overlays (bottom
// player, fullscreen, next-up, settings, visualizer) and live controls must
// never steer or trap a flying logo.
const FLIGHT_SOLID_SELECTOR = 'a, img, h1, h2, h3, h4, h5, h6, p, li, .release-card'
const FLIGHT_IGNORED_REGION_SELECTOR = [
  '.flying-logos',
  '.flying-logos--static',
  '.ui-empty',
  '.now-playing-bar',
  '.now-playing-fullscreen',
  '.now-playing-nextup',
  '.audio-settings-panel',
  '.site-settings-panel',
  '.site-pip',
  '.my-arts-top',
  '.visualizer-module',
  '.home-now-controls',
  '.controls',
  '.shop-lightbox',
  '[role="dialog"]',
].join(', ')
// Spawning still avoids fixed bars/visualizers and all interactive controls,
// but unlike flight it must treat them as solid no-spawn boxes.
const SPAWN_IGNORED_REGION_SELECTOR = [
  '.flying-logos',
  '.flying-logos--static',
  '.ui-empty',
  '.shop-lightbox',
  '[role="dialog"]',
].join(', ')
// Collision hitbox: 65% of the sprite, centered (48px cassette -> 31.2px,
// fits the 32px channel right of the filter row).
const HITBOX_SCALE = 0.65
// Content collisions are off until the fixed layer is confirmed stable in
// every browser: scrolling content must never be able to steer the flight.
const CONTENT_COLLISIONS = true
// Acid pink accent recolor for the cassette (applied over its purple source).
const ACID_STYLE = 'sepia(1) saturate(3.2) hue-rotate(285deg) brightness(1.08) contrast(1.05)'
const BLACK_STYLE = 'grayscale(1) brightness(0.82) contrast(1.1)'
const PIXEL_HILL = 8
const HIT_MIN_IMPACT = 40

type Rect = { l: number; t: number; r: number; b: number }

export function FlyingLogos(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
}) {
  const [flying, setFlying] = createSignal(false)
  const els: Array<HTMLAnchorElement | undefined> = []
  const canvases: Array<HTMLCanvasElement | undefined> = []
  const sources: Array<HTMLImageElement | undefined> = []
  const smalls: Array<HTMLCanvasElement | undefined> = []
  const pos = ITEMS.map((item, i) => ({
    x: i === 0 ? 48 : 320,
    y: i === 0 ? 96 : 240,
    vx: item.vx,
    vy: item.vy,
    paused: false,
    angle: 0,
    angVel: 0,
    sx: 1,
    sy: 1,
    svx: 0,
    svy: 0,
    kx: 0,
    ky: 0,
    skvx: 0,
    skvy: 0,
    hits: 0,
    pixFactor: 0,
    wobPhase: i * 1.7,
    nextAimAt: 0,
    aimUntil: 0,
    lastHitAt: -1000,
    dragging: false,
    dragMoved: false,
    suppressClick: false,
    dragOffX: 0,
    dragOffY: 0,
    velX: 0,
    velY: 0,
    lastPX: 0,
    lastPY: 0,
    lastPT: 0,
  }))
  let raf = 0
  let lastTs = 0
  let containerEl: HTMLDivElement | undefined
  let spawnEls: Element[] = []
  let flightEls: Element[] = []
  let solidsDirty = true
  let hasPlaced = false

  function hitbox(
    x: number,
    y: number,
    item: FlyItem,
    scale = HITBOX_SCALE,
  ): { x: number; y: number; w: number; h: number } {
    const w = item.w * scale
    const h = item.h * scale
    return { x: x + (item.w - w) / 2, y: y + (item.h - h) / 2, w, h }
  }

  function hasFixedOrStickyAncestor(el: Element): boolean {
    let node: Element | null = el
    while (node && node !== document.body && node !== document.documentElement) {
      const pos = getComputedStyle(node).position
      if (pos === 'fixed' || pos === 'sticky') return true
      node = node.parentElement
    }
    return false
  }

  function isUsableSolid(el: Element, spawn: boolean): boolean {
    if (el.closest(spawn ? SPAWN_IGNORED_REGION_SELECTOR : FLIGHT_IGNORED_REGION_SELECTOR)) return false
    if (!spawn) {
      if (el.closest('button, input, select, textarea, label, [role="button"], [role="slider"], [role="tab"]')) return false
    }
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false
    if (hasFixedOrStickyAncestor(el)) return false
    const r = el.getBoundingClientRect()
    return r.width > 0.5 && r.height > 0.5
  }

  function querySolids() {
    spawnEls = [...document.querySelectorAll(SPAWN_SOLID_SELECTOR)].filter((el) => isUsableSolid(el, true))
    flightEls = [...document.querySelectorAll(FLIGHT_SOLID_SELECTOR)].filter((el) => isUsableSolid(el, false))
    solidsDirty = false
  }

  function elementRects(el: Element, ox: number, oy: number): Rect[] {
    // Text blocks are solid along their actual text lines, not across the
    // whole paragraph box: a wide <p> is mostly empty air and would act as
    // an invisible wall otherwise.
    const raw: DOMRect[] | DOMRectList = /^(H[1-6]|P|LI)$/.test(el.tagName)
      ? (() => {
          const lines: DOMRect[] = []
          for (const node of el.childNodes) {
            if (node.nodeType !== Node.TEXT_NODE || !(node.textContent ?? '').trim()) continue
            const range = document.createRange()
            range.selectNodeContents(node)
            for (const rect of Array.from(range.getClientRects())) lines.push(rect as DOMRect)
            range.detach?.()
          }
          if (lines.length === 0) return [el.getBoundingClientRect()]
          return lines
        })()
      : [el.getBoundingClientRect()]
    const out: Rect[] = []
    for (const r of Array.from(raw)) {
      if (r.width <= 0 || r.height <= 0) continue
      out.push({ l: r.left - ox, t: r.top - oy, r: r.right - ox, b: r.bottom - oy })
    }
    return out
  }

  // Measure rects of solids near the logo right now (cached layout reads are
  // cheap; far rects are measured on demand when the logo approaches, so
  // layout shifts never leave ghost obstacles behind).
  function nearRects(p: (typeof pos)[number], item: FlyItem): Rect[] {
    const reach = 200
    const out: Rect[] = []
    const cr = containerEl?.getBoundingClientRect()
    const ox = cr?.left ?? 0
    const oy = cr?.top ?? 0
    for (const el of flightEls) {
      for (const r of elementRects(el, ox, oy)) {
        if (r.r < p.x - reach || r.l > p.x + item.w + reach) continue
        if (r.b < p.y - reach || r.t > p.y + item.h + reach) continue
        out.push(r)
      }
    }
    return out
  }

  function overlapsAny(x: number, y: number, item: FlyItem, rects: Rect[], pad = 0): boolean {
    const left = x - pad
    const top = y - pad
    const right = x + item.w + pad
    const bottom = y + item.h + pad
    for (const r of rects) {
      if (left < r.r && right > r.l && top < r.b && bottom > r.t) return true
    }
    return false
  }

  // Spot with the largest clearance from every solid element (scanning from
  // the preferred corner). Sealed pockets like the strip above the nav row
  // have small clearance and lose to the open page area, so logos never
  // spawn or teleport into a pocket they cannot leave.
  function collectRects(els: Element[], offset?: { x: number; y: number }): Rect[] {
    const rects: Rect[] = []
    const cr = containerEl?.getBoundingClientRect()
    const ox = cr?.left ?? 0
    const oy = cr?.top ?? 0
    for (const el of els) {
      for (const r of elementRects(el, ox, oy)) rects.push(r)
    }
    if (offset) {
      rects.push({
        l: offset.x,
        t: offset.y,
        r: offset.x + 48,
        b: offset.y + 48,
      })
    }
    return rects
  }

  function findFreeSpot(
    item: FlyItem,
    fromRight: boolean,
    rects: Rect[],
    avoid?: { x: number; y: number },
  ): { x: number; y: number } {
    const maxX = Math.max(0, (containerEl?.clientWidth ?? window.innerWidth) - item.w)
    const containerMaxY = Math.max(0, (containerEl?.clientHeight ?? window.innerHeight) - item.h)
    const cr = containerEl?.getBoundingClientRect()
    const visibleBottom = (window.innerHeight || 900) - Math.max(0, cr?.top ?? 0) - 80
    const visibleMaxY = Math.max(0, Math.min(containerMaxY, visibleBottom - item.h))
    const searches = [
      { maxY: visibleMaxY, step: 24 },
      { maxY: containerMaxY, step: 32 },
      { maxY: containerMaxY, step: 12 },
    ]
    let best = { x: Math.min(48, maxX), y: Math.min(96, visibleMaxY) }
    let bestClearance = -1
    for (const { maxY, step } of searches) {
      const ys: number[] = []
      for (let y = 0; y <= maxY; y += step) ys.push(y)
      if (ys.length === 0 || ys[ys.length - 1] !== maxY) ys.push(maxY)
      const xs: number[] = []
      for (let x = 0; x <= maxX; x += step) xs.push(x)
      if (xs.length === 0 || xs[xs.length - 1] !== maxX) xs.push(maxX)
      if (fromRight) xs.reverse()
      const yOrder = fromRight ? [...ys].reverse() : ys
      bestClearance = -1
      for (const y of yOrder) {
        for (const x of xs) {
          if (overlapsAny(x, y, item, rects, 8)) continue
          if (avoid && Math.hypot(x + item.w / 2 - avoid.x, y + item.h / 2 - avoid.y) < 150) continue
          let clearance = Infinity
          for (const r of rects) {
            const dx = Math.max(r.l - (x + item.w), x - r.r, 0)
            const dy = Math.max(r.t - (y + item.h), y - r.b, 0)
            const d = Math.hypot(dx, dy)
            if (d < clearance) clearance = d
            if (clearance === 0) break
          }
          if (clearance > bestClearance) {
            bestClearance = clearance
            best = { x, y }
            if (clearance >= 240) return best
          }
        }
      }
      if (bestClearance >= 0) return best
    }
    // Fallback: minimum-overlap spot if every sampled spot touches something.
    let leastOverlap = Infinity
    for (let y = 0; y <= containerMaxY; y += 24) {
      for (let x = 0; x <= maxX; x += 24) {
        let overlap = 0
        for (const r of rects) {
          const ox = Math.min(x + item.w, r.r) - Math.max(x, r.l) + 8
          const oy = Math.min(y + item.h, r.b) - Math.max(y, r.t) + 8
          if (ox > 0 && oy > 0) overlap += ox * oy
        }
        if (overlap < leastOverlap) {
          leastOverlap = overlap
          best = { x, y }
        }
      }
    }
    return best
  }

  function placeAtFreeSpots() {
    if (solidsDirty) querySolids()
    const rects = collectRects(spawnEls)
    ITEMS.forEach((item, i) => {
      const avoidRectList = [...rects]
      for (let j = 0; j < i; j++) {
        avoidRectList.push({ l: pos[j].x, t: pos[j].y, r: pos[j].x + ITEMS[j].w, b: pos[j].y + ITEMS[j].h })
      }
      const now = performance.now()
      const spot = findFreeSpot(item, i === 1, avoidRectList)
      pos[i].x = spot.x
      pos[i].y = spot.y
      pos[i].vx = item.vx
      pos[i].vy = item.vy
      pos[i].nextAimAt = now + 1200 + i * 700 + Math.random() * 1200
      pos[i].aimUntil = 0
      pos[i].lastHitAt = -1000
    })
    hasPlaced = true
  }

  function clampPositions() {
    const maxX = Math.max(0, (containerEl?.clientWidth ?? window.innerWidth) - 1)
    const maxY = Math.max(0, (containerEl?.clientHeight ?? window.innerHeight) - 1)
    ITEMS.forEach((item, i) => {
      pos[i].x = Math.min(Math.max(0, pos[i].x), Math.max(0, maxX - item.w))
      pos[i].y = Math.min(Math.max(0, pos[i].y), Math.max(0, maxY - item.h))
    })
  }

  // One-shot aim at the nearest filter control in the section: velocity only, fired every
  // 5-9s. Wander is paused briefly so the aim reads as a deliberate glide;
  // collisions still reflect normally, so a blocked aim just bounces off.
  function aimAtFilters(p: (typeof pos)[number], item: FlyItem, ts: number) {
    const targets = document.querySelectorAll(
      '.music-filters button, .music-filters input, .music-filters select',
    )
    const cr = containerEl?.getBoundingClientRect()
    const ox = cr?.left ?? 0
    const oy = cr?.top ?? 0
    let bestEl: Element | null = null
    let bestDx = Infinity
    for (const el of targets) {
      const r = el.getBoundingClientRect()
      if (r.width === 0) continue
      const dx = Math.abs(r.left + r.width / 2 - ox - (p.x + item.w / 2))
      if (dx < bestDx) {
        bestDx = dx
        bestEl = el
      }
    }
    if (!bestEl) return
    const r = bestEl.getBoundingClientRect()
    if (r.width === 0) return
    const dx = r.left + r.width / 2 - ox - (p.x + item.w / 2)
    const dy = r.top + r.height / 2 - oy - (p.y + item.h / 2)
    const dist = Math.hypot(dx, dy)
    if (dist < 1) return
    const speed = Math.hypot(item.vx, item.vy)
    p.vx = (dx / dist) * speed
    p.vy = (dy / dist) * speed
    p.aimUntil = ts + 700
  }

  // Triangular hill over the hit counter: pixelation rises hit by hit up to
  // the threshold, then falls back to zero (crisp) at the top of the hill.
  // Steps are capped at 3x (crisp / 2x / 3x).
  function pixelLevel(hits: number): number {
    const phase = hits % (PIXEL_HILL * 2)
    return phase <= PIXEL_HILL ? phase / PIXEL_HILL : 2 - phase / PIXEL_HILL
  }

  // Downscale render (pixelation cache): only re-rendered when the
  // quantized pixel factor actually changes.
  function renderSmall(i: number) {
    const item = ITEMS[i]
    const img = sources[i]
    const small = smalls[i]
    if (!img || !small || !img.complete || img.naturalWidth === 0) return
    const level = item.noDegrade ? 0 : pixelLevel(pos[i].hits)
    const factor = Math.min(3, Math.max(1, Math.round(1 + level * 2)))
    if (factor === pos[i].pixFactor) return
    pos[i].pixFactor = factor
    const sw = Math.max(1, Math.round(item.w / factor))
    const sh = Math.max(1, Math.round(item.h / factor))
    small.width = sw
    small.height = sh
    const sctx = small.getContext('2d')
    if (!sctx) return
    sctx.clearRect(0, 0, sw, sh)
    sctx.drawImage(img, 0, 0, sw, sh)
  }

  // Per-frame blit with a subtle travelling wave: each row strip is offset
  // by a sine of its height and time, wobbling the body silhouette.
  function blitWave(i: number, ts: number) {
    const item = ITEMS[i]
    const canvas = canvases[i]
    const small = smalls[i]
    if (!canvas || !small || small.width === 0) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, item.w, item.h)
    ctx.imageSmoothingEnabled = false
    const t = ts / 1000
    const strip = 2
    const srcStripH = (small.height / item.h) * strip
    for (let y = 0; y < item.h; y += strip) {
      const off = Math.round(1.7 * Math.sin(y * 0.35 + t * 6 + pos[i].wobPhase))
      ctx.drawImage(small, 0, (y / item.h) * small.height, small.width, srcStripH, off, y, item.w, strip)
    }
  }

  function clampSpin(p: (typeof pos)[number]) {
    if (!Number.isFinite(p.angVel)) p.angVel = 0
    p.angVel = Math.max(-240, Math.min(240, p.angVel))
  }

  function enforceSpeed(p: (typeof pos)[number], item: FlyItem) {
    const base = Math.hypot(item.vx, item.vy) || 120
    let sp = Math.hypot(p.vx, p.vy)
    if (!Number.isFinite(sp) || sp < 1) {
      p.vx = item.vx
      p.vy = item.vy
      sp = base
    }
    const min = base * 0.72
    const max = base * 1.55
    if (sp < min || sp > max) {
      const k = Math.max(min, Math.min(max, sp)) / sp
      p.vx *= k
      p.vy *= k
    }
  }

  function onHit(i: number, nx: number, ny: number, impact: number, ts: number) {
    const p = pos[i]
    if (ts - p.lastHitAt < 70) return
    p.lastHitAt = ts
    if (impact > HIT_MIN_IMPACT) p.hits++
    // Spin impulse: direction follows the tangential travel direction.
    const tangential = -p.vy * nx + p.vx * ny
    const spinDir = tangential >= 0 ? 1 : -1
    p.angVel += spinDir * Math.min(180, impact * 0.85)
    clampSpin(p)
    // Squash along the impact axis, bulge across it (springy body), plus a
    // shear (form distortion) impulse from the tangential travel direction:
    // the body drags sideways along the wall it just hit.
    if (nx !== 0) {
      p.svx = Math.max(-12, Math.min(12, p.svx - Math.sign(p.vx) * impact * 0.012))
      p.svy = Math.max(-12, Math.min(12, p.svy + impact * 0.007))
      p.skvy = Math.max(-160, Math.min(160, p.skvy + p.vy * 0.55))
    } else {
      p.svy = Math.max(-12, Math.min(12, p.svy - Math.sign(p.vy) * impact * 0.012))
      p.svx = Math.max(-12, Math.min(12, p.svx + impact * 0.007))
      p.skvx = Math.max(-160, Math.min(160, p.skvx + p.vx * 0.55))
    }
  }

  // Randomize the reflection angle a little on edge hits so trajectories
  // do not lock into periodic straight diagonals bouncing edge to edge.
  function jitterVelocity(p: (typeof pos)[number]) {
    const a = (Math.random() - 0.5) * 0.35
    const c = Math.cos(a)
    const s = Math.sin(a)
    const vx = p.vx
    const vy = p.vy
    p.vx = vx * c - vy * s
    p.vy = vx * s + vy * c
  }

  function collide(p: (typeof pos)[number], i: number, item: FlyItem, rects: Rect[], ts: number) {
    const hb = hitbox(p.x, p.y, item)
    for (let pass = 0; pass < 8; pass++) {
      let hit = false
      for (const r of rects) {
        // Content that scrolled over the logo covers its centre: ignore it
        // completely rather than letting page scroll steer or teleport it.
        const centerX = hb.x + hb.w / 2
        const centerY = hb.y + hb.h / 2
        if (centerX > r.l && centerX < r.r && centerY > r.t && centerY < r.b) continue
        const overlapX = Math.min(hb.x + hb.w, r.r) - Math.max(hb.x, r.l)
        if (overlapX <= 0) continue
        const overlapY = Math.min(hb.y + hb.h, r.b) - Math.max(hb.y, r.t)
        if (overlapY <= 0) continue
        if (overlapX <= overlapY) {
          const outward = centerX < (r.l + r.r) / 2 ? -1 : 1
          const impact = Math.abs(p.vx)
          const push = Math.min(overlapX, hb.w / 2 + 1)
          hb.x += outward * push
          if (p.vx * outward < 0) {
            p.vx = -p.vx
            if (ts - p.lastHitAt >= 70) jitterVelocity(p)
            onHit(i, -outward, 0, impact, ts)
          }
        } else {
          const outward = centerY < (r.t + r.b) / 2 ? -1 : 1
          const impact = Math.abs(p.vy)
          const push = Math.min(overlapY, hb.h / 2 + 1)
          hb.y += outward * push
          if (p.vy * outward < 0) {
            p.vy = -p.vy
            if (ts - p.lastHitAt >= 70) jitterVelocity(p)
            onHit(i, 0, -outward, impact, ts)
          }
        }
        enforceSpeed(p, item)
        hit = true
        break
      }
      if (!hit) break
    }
    p.x = hb.x - (item.w - hb.w) / 2
    p.y = hb.y - (item.h - hb.h) / 2
  }

  function paint(i: number, ts: number) {
    const p = pos[i]
    const el = els[i]
    if (!el) return
    const wobbleRot = 3.2 * Math.sin(ts / 1000 * 5.3 + p.wobPhase)
    const wobbleScale = 1 + 0.022 * Math.sin(ts / 1000 * 8.1 + p.wobPhase * 1.7)
    el.style.transform =
      `translate3d(${p.x}px, ${p.y}px, 0) rotate(${p.angle + wobbleRot}deg) ` +
      `scale(${(p.sx * wobbleScale).toFixed(3)}, ${(p.sy / wobbleScale).toFixed(3)}) ` +
      `skewX(${p.kx.toFixed(2)}deg) skewY(${p.ky.toFixed(2)}deg)`
    renderSmall(i)
    blitWave(i, ts)
  }

  function frame(ts: number) {
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016)
    lastTs = ts
    if (solidsDirty) querySolids()
    const vw = containerEl?.clientWidth || window.innerWidth
    const vh = containerEl?.clientHeight || window.innerHeight
    ITEMS.forEach((item, i) => {
      const p = pos[i]
      const el = els[i]
      if (!el || p.paused || p.dragging) return
      if (ts >= p.nextAimAt) {
        aimAtFilters(p, item, ts)
        p.nextAimAt = ts + 5000 + Math.random() * 4000
      }
      // Organic wander: slowly curve the heading and breathe the speed
      // (relaxing toward the item's base cruise speed, never ratcheting).
      {
        const sp = Math.hypot(p.vx, p.vy)
        const t = ts / 1000
        const baseSpeed = Math.hypot(item.vx, item.vy)
        if (sp > 1) {
          const turn = ts >= p.aimUntil ? Math.sin(t * 0.9 + p.wobPhase * 3.1) * 0.95 : 0
          const ang = Math.atan2(p.vy, p.vx) + turn * dt * 0.85
          const desired = baseSpeed * (1 + 0.1 * Math.sin(t * 0.7 + p.wobPhase * 5.3))
          const adjusted = sp + (desired - sp) * Math.min(1, dt * 2)
          p.vx = Math.cos(ang) * adjusted
          p.vy = Math.sin(ang) * adjusted
        } else {
          p.vx = item.vx
          p.vy = item.vy
        }
      }
      enforceSpeed(p, item)
      p.x += p.vx * dt
      p.y += p.vy * dt
      // Edge bounds are hitbox-based: the sprite may overlap the viewport
      // edge by its inset.
      const hb0 = hitbox(0, 0, item)
      const insetX = (item.w - hb0.w) / 2
      const insetY = (item.h - hb0.h) / 2
      const minX = -insetX
      const maxX = vw - hb0.w - insetX
      const minY = -insetY
      const maxY = vh - hb0.h - insetY
      const baseSpeed = Math.hypot(item.vx, item.vy)
      if (p.x <= minX) {
        p.x = minX
        if (p.vx < 0) {
          const impact = Math.abs(p.vx)
          p.vx = impact
          if (ts - p.lastHitAt >= 70) jitterVelocity(p)
          if (p.vx < baseSpeed * 0.22) p.vx = baseSpeed * 0.35
          onHit(i, -1, 0, impact, ts)
        }
      } else if (p.x >= maxX) {
        p.x = Math.max(minX, maxX)
        if (p.vx > 0) {
          const impact = Math.abs(p.vx)
          p.vx = -impact
          if (ts - p.lastHitAt >= 70) jitterVelocity(p)
          if (p.vx > -baseSpeed * 0.22) p.vx = -baseSpeed * 0.35
          onHit(i, 1, 0, impact, ts)
        }
      }
      if (p.y <= minY) {
        p.y = minY
        if (p.vy < 0) {
          const impact = Math.abs(p.vy)
          p.vy = impact
          if (ts - p.lastHitAt >= 70) jitterVelocity(p)
          if (p.vy < baseSpeed * 0.22) p.vy = baseSpeed * 0.35
          onHit(i, 0, -1, impact, ts)
        }
      } else if (p.y >= maxY) {
        p.y = Math.max(minY, maxY)
        if (p.vy > 0) {
          const impact = Math.abs(p.vy)
          p.vy = -impact
          if (ts - p.lastHitAt >= 70) jitterVelocity(p)
          if (p.vy > -baseSpeed * 0.22) p.vy = -baseSpeed * 0.35
          onHit(i, 0, 1, impact, ts)
        }
      }
      const rects = CONTENT_COLLISIONS ? nearRects(p, item) : []
      collide(p, i, item, rects, ts)
      // Keep the corrected position inside the container edges in case a
      // content collision pushed the hitbox outward on the same frame.
      p.x = Math.max(minX, Math.min(maxX, p.x))
      p.y = Math.max(minY, Math.min(maxY, p.y))
      enforceSpeed(p, item)
      // Springy body: squash/bulge settle back to 1 with damped overshoot;
      // shear springs settle back to rectangular the same way.
      const spring = (s: number, v: number) => {
        const nv = v + (-60 * (s - 1) - 5 * v) * dt
        return [Math.min(1.35, Math.max(0.55, s + nv * dt)), Math.max(-10, Math.min(10, nv))] as const
      }
      ;[p.sx, p.svx] = spring(p.sx, p.svx)
      ;[p.sy, p.svy] = spring(p.sy, p.svy)
      const skewSpring = (s: number, v: number) => {
        const nv = v + (-35 * s - 3.5 * v) * dt
        return [Math.min(22, Math.max(-22, s + nv * dt)), Math.max(-160, Math.min(160, nv))] as const
      }
      ;[p.kx, p.skvx] = skewSpring(p.kx, p.skvx)
      ;[p.ky, p.skvy] = skewSpring(p.ky, p.skvy)
      clampSpin(p)
      p.angle = (p.angle + p.angVel * dt) % 360
      p.angVel *= Math.exp(-2.8 * dt)
      clampSpin(p)
      paint(i, ts)
    })
    raf = requestAnimationFrame(frame)
  }

  function startOrStop() {
    if (flying()) return
    setFlying(true)
    // First start spawns at free spots; later restarts resume in place
    // instead of teleporting to a spawn spot.
    if (!hasPlaced) placeAtFreeSpots()
    else clampPositions()
    lastTs = 0
    raf = requestAnimationFrame(frame)
  }

  const sizeLayer = () => {
    if (!containerEl) return
    containerEl.style.height = Math.max(document.documentElement.scrollHeight, window.innerHeight) + 'px'
  }

  onMount(() => {
    ITEMS.forEach((item, i) => {
      const img = new Image()
      img.src = item.img
      sources[i] = img
      smalls[i] = document.createElement('canvas')
      img.onload = () => {
        pos[i].pixFactor = 0
        renderSmall(i)
        blitWave(i, performance.now())
      }
    })
    sizeLayer()
    startOrStop()
    const classObserver = new MutationObserver(() => startOrStop())
    classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    const contentObserver = new MutationObserver((records) => {
      const external = records.some(
        (r) => !(r.target instanceof Element && r.target.closest('.flying-logos')),
      )
      if (external) solidsDirty = true
    })
    contentObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    })
    const refreshTimer = setInterval(() => {
      solidsDirty = true
      sizeLayer()
    }, 1500)
    onCleanup(() => {
      classObserver.disconnect()
      contentObserver.disconnect()
      clearInterval(refreshTimer)
      cancelAnimationFrame(raf)
    })
  })

  const linkProps = (item: FlyItem, i: number) => {
    const endDrag = () => {
      const p = pos[i]
      if (!p.dragging) return
      p.dragging = false
      p.paused = false
      if (!p.dragMoved) return
      p.suppressClick = true
      const base = Math.hypot(item.vx, item.vy)
      const decay = Math.exp(-(performance.now() - p.lastPT) / 120)
      let vx = p.velX * decay
      let vy = p.velY * decay
      const sp = Math.hypot(vx, vy)
      if (sp > 1) {
        const c = Math.max(base * 0.6, Math.min(base * 4, sp)) / sp
        vx *= c
        vy *= c
        p.vx = vx
        p.vy = vy
        p.angVel += Math.max(-260, Math.min(260, vx * 0.35))
      }
      p.aimUntil = 0
      p.nextAimAt = performance.now() + 5000 + Math.random() * 4000
    }
    return {
      href: `/${item.kind}`,
      class: 'flying-logo',
      'aria-label': item.alt,
      draggable: false,
      onDragStart: (e: DragEvent) => e.preventDefault(),
      onClick: (e: MouseEvent) => {
        if (pos[i].suppressClick) {
          pos[i].suppressClick = false
          e.preventDefault()
          return
        }
        props.navigate(`/${item.kind}`, e)
      },
      onPointerEnter: () => {
        if (!pos[i].dragging) pos[i].paused = true
      },
      onPointerLeave: () => {
        if (!pos[i].dragging) pos[i].paused = false
      },
      onFocus: () => {
        pos[i].paused = true
      },
      onBlur: () => {
        if (!pos[i].dragging) pos[i].paused = false
      },
      onPointerDown: (e: PointerEvent) => {
        if (!flying()) return
        // Low-performance tiers: logos fly but cannot be grabbed.
        const htmlClass = document.documentElement.classList
        if (htmlClass.contains('tier-0') || htmlClass.contains('tier-1')) return
        const p = pos[i]
        p.dragging = true
        p.dragMoved = false
        p.suppressClick = false
        const crDown = containerEl?.getBoundingClientRect()
        p.dragOffX = e.clientX - (crDown?.left ?? 0) - p.x
        p.dragOffY = e.clientY - (crDown?.top ?? 0) - p.y
        p.lastPX = e.clientX
        p.lastPY = e.clientY
        p.lastPT = performance.now()
        p.velX = 0
        p.velY = 0
        try {
          ;(e.currentTarget as HTMLElement | null)?.setPointerCapture(e.pointerId)
        } catch {
          /* capture unsupported */
        }
      },
      onPointerMove: (e: PointerEvent) => {
        const p = pos[i]
        if (!p.dragging) return
        const now = performance.now()
        const dtms = now - p.lastPT
        if (dtms > 0) {
          p.velX = p.velX * 0.65 + (((e.clientX - p.lastPX) / dtms) * 1000) * 0.35
          p.velY = p.velY * 0.65 + (((e.clientY - p.lastPY) / dtms) * 1000) * 0.35
          p.lastPX = e.clientX
          p.lastPY = e.clientY
          p.lastPT = now
        }
        const hb0 = hitbox(0, 0, item)
        const insetX = (item.w - hb0.w) / 2
        const insetY = (item.h - hb0.h) / 2
        const cr = containerEl?.getBoundingClientRect()
        const cw = containerEl?.clientWidth || window.innerWidth
        const ch = containerEl?.clientHeight || window.innerHeight
        const maxX = Math.max(-insetX, cw - hb0.w - insetX)
        const maxY = Math.max(-insetY, ch - hb0.h - insetY)
        const nx = Math.min(maxX, Math.max(-insetX, e.clientX - (cr?.left ?? 0) - p.dragOffX))
        const ny = Math.min(maxY, Math.max(-insetY, e.clientY - (cr?.top ?? 0) - p.dragOffY))
        if (Math.abs(nx - p.x) + Math.abs(ny - p.y) > 4) p.dragMoved = true
        p.x = nx
        p.y = ny
        paint(i, now)
      },
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
    }
  }

  return (
    <Show
      when={flying()}
      fallback={
        <div class="flying-logos flying-logos--static">
          <For each={ITEMS}>
            {(item) => (
              <a {...linkProps(item, ITEMS.indexOf(item))}>
                <img
                  src={item.img}
                  alt={item.alt}
                  draggable={false}
                  width={item.w}
                  height={item.h}
                  decoding="async"
                  style={item.kind === 'analogue' ? { filter: ACID_STYLE } : item.kind === 'unreleases' ? { filter: BLACK_STYLE } : undefined}
                />
              </a>
            )}
          </For>
        </div>
      }
    >
      <Portal>
      <div ref={(el) => { containerEl = el }} class="flying-logos" aria-hidden="false">
        <For each={ITEMS}>
          {(item, i) => (
            <a
              {...linkProps(item, i())}
              ref={(el) => {
                els[i()] = el
                const p = pos[i()]
                el.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`
              }}
            >
              <canvas
                draggable={false}
                ref={(el) => {
                  canvases[i()] = el
                }}
                width={item.w}
                height={item.h}
                aria-hidden="true"
                style={item.kind === 'analogue' ? { filter: ACID_STYLE } : item.kind === 'unreleases' ? { filter: BLACK_STYLE } : undefined}
              />
            </a>
          )}
        </For>
      </div>
      </Portal>
    </Show>
  )
}
