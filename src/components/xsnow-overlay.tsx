import { createEffect, onCleanup, onMount } from 'solid-js'
import type { DeviceTier } from '@/lib/perf/tier-detector'

const FLAKE_PATTERNS: ReadonlyArray<ReadonlyArray<string>> = [
  ['#'],
  ['##', '##'],
  ['.#.', '###', '.#.'],
  ['..#..', '..#..', '#####', '..#..', '..#..'],
  ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  ['...#...', '#..#..#', '.#.#.#.', '..###..', '.#.#.#.', '#..#..#', '...#...'],
  [
    '....#....',
    '....#....',
    '#...#...#',
    '.#..#..#.',
    '..##.##..',
    '#########',
    '..##.##..',
    '.#..#..#.',
    '#...#...#',
  ],
  [
    '#...#...#',
    '.#..#..#.',
    '..#.#.#..',
    '...###...',
    '#########',
    '...###...',
    '..#.#.#..',
    '.#..#..#.',
    '#...#...#',
  ],
]

const LIGHT_THEME_SHADOW = 'rgba(22, 28, 52, 0.58)'

interface Flake {
  x: number
  y: number
  shape: number
  vy: number
  sway: number
  swaySpeed: number
  phase: number
  windFactor: number
  angle: number
  spin: number
  alpha: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function pickShape(): number {
  const roll = Math.random()
  if (roll < 0.34) return 0
  if (roll < 0.52) return 1
  if (roll < 0.68) return 2
  if (roll < 0.8) return 3
  if (roll < 0.89) return 4
  if (roll < 0.95) return 5
  if (roll < 0.985) return 6
  return 7
}

function targetFlakeCount(width: number, height: number, tier: DeviceTier): number {
  const base = clamp(Math.round((width * height) / 11000), 48, 240)
  const tierFactor = tier <= 2 ? 0.7 : tier === 3 ? 1 : 1.2
  return Math.max(24, Math.round(base * tierFactor))
}

function readLightTheme(): boolean {
  return document.documentElement.dataset.theme === 'light'
}

function buildSprites(pixelRatio: number, light: boolean): HTMLCanvasElement[] {
  return FLAKE_PATTERNS.map((pattern) => {
    const rows = pattern.length
    const cols = pattern[0].length
    const pad = light ? 2 : 0
    const sprite = document.createElement('canvas')
    sprite.width = Math.max(1, Math.round((cols + pad * 2) * pixelRatio))
    sprite.height = Math.max(1, Math.round((rows + pad * 2) * pixelRatio))
    const spriteCtx = sprite.getContext('2d')
    if (!spriteCtx) return sprite

    const paint = (offsetX: number, offsetY: number, color: string) => {
      spriteCtx.fillStyle = color
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          if (pattern[row][col] !== '#') continue
          spriteCtx.fillRect(
            Math.round((offsetX + col) * pixelRatio),
            Math.round((offsetY + row) * pixelRatio),
            pixelRatio,
            pixelRatio,
          )
        }
      }
    }

    if (light) paint(pad + 1, pad + 1, LIGHT_THEME_SHADOW)
    paint(pad, pad, '#ffffff')
    return sprite
  })
}

interface SnowController {
  start(): void
  stop(): void
  dispose(): void
}

function createSnowController(canvas: HTMLCanvasElement, getTier: () => DeviceTier): SnowController {
  const ctx = canvas.getContext('2d')
  if (!ctx) return { start() {}, stop() {}, dispose() {} }

  let width = 0
  let height = 0
  let pixelRatio = 1
  let sprites: HTMLCanvasElement[] = []
  let lightTheme = false
  const flakes: Flake[] = []
  let running = false
  let rafId = 0
  let lastFrame = 0

  const fillFlake = (flake: Flake, initial: boolean) => {
    const shape = pickShape()
    flake.shape = shape
    const span = FLAKE_PATTERNS[shape].length
    const sizeDepth = span <= 2 ? 0 : span <= 3 ? 0.3 : span <= 5 ? 0.55 : span <= 7 ? 0.8 : 1
    const depth = clamp(sizeDepth + (Math.random() - 0.5) * 0.4, 0, 1)
    flake.vy = 18 + depth * 48 + Math.random() * 10
    flake.sway = 4 + depth * 14 + Math.random() * 4
    flake.swaySpeed = 0.5 + Math.random() * 1.3
    flake.phase = Math.random() * Math.PI * 2
    flake.windFactor = 0.45 + depth * 0.85
    flake.angle = Math.random() * Math.PI * 2
    flake.spin = (Math.random() - 0.5) * (0.5 + depth * 1.8)
    flake.alpha = 0.55 + depth * 0.4
    flake.x = Math.random() * width
    flake.y = initial ? Math.random() * height : -16 - Math.random() * 40
  }

  const ensureFlakes = () => {
    const target = targetFlakeCount(width, height, getTier())
    while (flakes.length < target) {
      const flake = {} as Flake
      fillFlake(flake, true)
      flakes.push(flake)
    }
    if (flakes.length > target) flakes.length = target
  }

  const rebuildSprites = () => {
    lightTheme = readLightTheme()
    sprites = buildSprites(pixelRatio, lightTheme)
  }

  const resizeCanvas = () => {
    width = Math.max(1, window.innerWidth)
    height = Math.max(1, window.innerHeight)
    const nextPixelRatio =
      (window.devicePixelRatio || 1) >= 1.5 && getTier() >= 3 ? 2 : 1
    if (nextPixelRatio !== pixelRatio || sprites.length === 0) {
      pixelRatio = nextPixelRatio
      rebuildSprites()
    }
    const nextWidth = Math.max(1, Math.round(width * pixelRatio))
    const nextHeight = Math.max(1, Math.round(height * pixelRatio))
    if (canvas.width !== nextWidth || canvas.height !== nextHeight) {
      canvas.width = nextWidth
      canvas.height = nextHeight
    }
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
    ctx.imageSmoothingEnabled = false
  }

  const draw = () => {
    ctx.clearRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = false
    for (const flake of flakes) {
      const sprite = sprites[flake.shape]
      if (!sprite) continue
      const spriteWidth = sprite.width / pixelRatio
      const spriteHeight = sprite.height / pixelRatio
      ctx.globalAlpha = flake.alpha
      ctx.save()
      ctx.translate(flake.x, flake.y)
      ctx.rotate(flake.angle)
      ctx.drawImage(sprite, -spriteWidth / 2, -spriteHeight / 2, spriteWidth, spriteHeight)
      ctx.restore()
    }
    ctx.globalAlpha = 1
  }

  const update = (deltaSeconds: number, timeSeconds: number) => {
    const wind =
      (Math.sin(timeSeconds * 0.17) * 0.55 +
        Math.sin(timeSeconds * 0.43 + 1.8) * 0.25 +
        Math.sin(timeSeconds * 0.07 + 0.6) * 0.35) *
      32
    for (const flake of flakes) {
      const sway = Math.sin(timeSeconds * flake.swaySpeed + flake.phase) * flake.sway
      flake.x += (wind * flake.windFactor + sway) * deltaSeconds
      flake.y += flake.vy * deltaSeconds
      flake.angle += flake.spin * deltaSeconds
      if (flake.y - 12 > height) fillFlake(flake, false)
      if (flake.x < -14) flake.x = width + 14
      else if (flake.x > width + 14) flake.x = -14
    }
  }

  const frame = (now: number) => {
    if (!running) return
    const deltaSeconds = clamp((now - lastFrame) / 1000, 0, 0.05)
    lastFrame = now
    update(deltaSeconds, now / 1000)
    draw()
    rafId = requestAnimationFrame(frame)
  }

  const start = () => {
    resizeCanvas()
    ensureFlakes()
    if (running) return
    running = true
    lastFrame = performance.now()
    rafId = requestAnimationFrame(frame)
  }

  const stop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (!running) return
    running = false
    ctx.clearRect(0, 0, width, height)
  }

  const onResize = () => {
    resizeCanvas()
    ensureFlakes()
    if (running) draw()
  }

  const themeObserver = new MutationObserver(() => {
    if (readLightTheme() !== lightTheme) {
      rebuildSprites()
      if (running) draw()
    }
  })
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  })
  window.addEventListener('resize', onResize, { passive: true })

  const dispose = () => {
    stop()
    themeObserver.disconnect()
    window.removeEventListener('resize', onResize)
  }

  return { start, stop, dispose }
}

export function XsnowOverlay(props: { active: boolean; tier: DeviceTier }) {
  let canvas: HTMLCanvasElement | undefined
  let controller: SnowController | undefined

  const sync = () => {
    const active = props.active
    const tier = props.tier
    if (active && tier >= 2 && !document.hidden) controller?.start()
    else controller?.stop()
  }

  onMount(() => {
    if (!canvas) return
    controller = createSnowController(canvas, () => props.tier)
    const onVisibilityChange = () => sync()
    document.addEventListener('visibilitychange', onVisibilityChange)
    onCleanup(() => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      controller?.dispose()
    })
  })

  createEffect(() => {
    sync()
  })

  return <canvas ref={canvas} class="xsnow-overlay" aria-hidden="true" />
}
