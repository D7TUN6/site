/* Unspooled VHS empty state for the video grid.
 *
 * Exports plain DOM helpers so the Solid page and the live runtime enhancer
 * share one implementation. The cassette is HTML/CSS; the tape spill is a
 * small SVG simulation that keeps unspooling from the mouth of the cassette.
 */

const NS = 'http://www.w3.org/2000/svg'

const LOG_LINES = [
  ['sector video/ unmapped', ''],
  ['buffer state: zero streams found', ''],
  ['[status: tape unspooled / awaiting signal sync]', 'vhs-log-status'],
  ['00:00:00 -- no visual frames recorded in this sector.', 'vhs-log-time'],
]

export function vhsEmptyMarkup() {
  const log = LOG_LINES.map(
    ([text, cls]) =>
      '<div' + (cls ? ' class="' + cls + '"' : '') + '><span class="vhs-log-caret">&gt;</span>' + text + '</div>',
  ).join('')

  return (
    '<div class="video-empty-log">' +
    log +
    '</div>' +
    '<div class="vhs-stage">' +
    '<div class="vhs-cassette" aria-hidden="true">' +
    '<div class="vhs-shell">' +
    '<span class="vhs-screw vhs-screw-tl"></span>' +
    '<span class="vhs-screw vhs-screw-tr"></span>' +
    '<span class="vhs-screw vhs-screw-bl"></span>' +
    '<span class="vhs-screw vhs-screw-br"></span>' +
    '<div class="vhs-label">' +
    '<div class="vhs-label-row"><span class="vhs-brand">D7TUN6</span>' +
    '<span class="vhs-tape-type">VHS &middot; E-180</span></div>' +
    '<div class="vhs-label-title">VIDEO ARCHIVE</div>' +
    '<div class="vhs-label-row vhs-label-meta"><span>SP</span><span>NTSC</span>' +
    '<span>HI-FI STEREO</span></div>' +
    '<span class="vhs-barcode"></span>' +
    '</div>' +
    '<div class="vhs-window">' +
    '<span class="vhs-reel vhs-reel-left"><span class="vhs-reel-pack"></span>' +
    '<span class="vhs-reel-spin"></span><span class="vhs-reel-hub"></span></span>' +
    '<span class="vhs-reel vhs-reel-right"><span class="vhs-reel-pack"></span>' +
    '<span class="vhs-reel-spin"></span><span class="vhs-reel-hub"></span></span>' +
    '<span class="vhs-window-glare"></span>' +
    '<svg class="vhs-cracks" viewBox="0 0 100 100" preserveAspectRatio="none">' +
    '<path d="M17 11 L31 25 L27 37 L43 51 L39 69 L45 83" />' +
    '<path d="M83 7 L69 21 L75 33 L59 47 L64 63 L51 81" />' +
    '<path d="M27 37 L13 43 L6 57" />' +
    '<path d="M75 33 L89 29 L97 39" />' +
    '<path d="M43 51 L57 55 L69 49" />' +
    '<path d="M45 83 L55 88 L61 80" />' +
    '<path class="vhs-crack-hot" d="M31 25 L38 27 L43 22" />' +
    '<circle class="vhs-crack-hot" cx="43" cy="51" r="1.4" />' +
    '</svg>' +
    '</div>' +
    '<span class="vhs-ribs vhs-ribs-left"></span>' +
    '<span class="vhs-ribs vhs-ribs-right"></span>' +
    '<div class="vhs-mouth">' +
    '<span class="vhs-torn vhs-torn-a"></span>' +
    '<span class="vhs-torn vhs-torn-b"></span>' +
    '</div>' +
    '</div>' +
    '</div>' +
    '<svg class="vhs-spill" viewBox="0 0 1000 700" preserveAspectRatio="none" aria-hidden="true">' +
    '<defs>' +
    '<linearGradient id="vhs-tape-grad" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#4b4253" />' +
    '<stop offset="0.5" stop-color="#221c2a" />' +
    '<stop offset="1" stop-color="#0b0810" />' +
    '</linearGradient>' +
    '<pattern id="vhs-tape-pattern" width="30" height="30" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">' +
    '<rect width="30" height="30" fill="#191320" />' +
    '<path d="M0 5 H30 M0 15 H30 M0 25 H30" stroke="#3e3548" stroke-width="4" opacity="0.6" />' +
    '<path d="M0 10 H30 M0 20 H30" stroke="#09060d" stroke-width="3" opacity="0.7" />' +
    '</pattern>' +
    '</defs>' +
    '<g class="vhs-spill-pool"></g>' +
    '<g class="vhs-spill-ribbons"></g>' +
    '</svg>' +
    '</div>'
  )
}

function mkPath(stroke, width, opacity) {
  const path = document.createElementNS(NS, 'path')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', stroke)
  path.setAttribute('stroke-width', String(width))
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  path.setAttribute('vector-effect', 'non-scaling-stroke')
  if (opacity != null) path.setAttribute('opacity', String(opacity))
  return path
}

export function mountVhsEmpty(root) {
  const stage = root.querySelector('.vhs-stage')
  const svg = root.querySelector('.vhs-spill')
  if (!stage || !svg) return function () {}
  const poolGroup = svg.querySelector('.vhs-spill-pool')
  const ribbonGroup = svg.querySelector('.vhs-spill-ribbons')
  if (!poolGroup || !ribbonGroup) return function () {}

  const W = 1000
  const H = 700
  const FLOOR = H - 12

  // Measured from the DOM so the tape leaves the actual cassette mouth at any
  // viewport size instead of a hardcoded point.
  let mouthX = W / 2
  let mouthY = 330
  let riseSpan = 300

  const pool = document.createElementNS(NS, 'path')
  pool.setAttribute('fill', 'url(#vhs-tape-pattern)')
  poolGroup.appendChild(pool)

  const poolShade = document.createElementNS(NS, 'path')
  poolShade.setAttribute('fill', 'url(#vhs-tape-grad)')
  poolShade.setAttribute('opacity', '0.55')
  poolGroup.appendChild(poolShade)

  const poolEdge = mkPath('#8e829e', 6, 0.6)
  poolGroup.appendChild(poolEdge)

  const poolEdgeHi = mkPath('#ded5ea', 1.7, 0.5)
  poolGroup.appendChild(poolEdgeHi)

  const layerPaths = []
  for (let i = 0; i < 9; i++) {
    const path = mkPath('#c8bfd4', 2.6, Math.max(0.12, 0.3 - i * 0.02))
    poolGroup.appendChild(path)
    layerPaths.push(path)
  }

  const coils = []
  for (let i = 0; i < 14; i++) {
    const ellipse = document.createElementNS(NS, 'ellipse')
    ellipse.setAttribute('fill', 'none')
    ellipse.setAttribute('stroke', '#d2c9df')
    ellipse.setAttribute('stroke-width', '2.2')
    ellipse.setAttribute('vector-effect', 'non-scaling-stroke')
    poolGroup.appendChild(ellipse)
    coils.push(ellipse)
  }

  const sideLeft = mkPath('#9a8fac', 7, 0.55)
  const sideRight = mkPath('#9a8fac', 7, 0.55)
  ribbonGroup.appendChild(sideLeft)
  ribbonGroup.appendChild(sideRight)

  const ribbons = []
  for (let i = 0; i < 6; i++) {
    const group = document.createElementNS(NS, 'g')
    const shadow = mkPath('#07050b', 15, 0.75)
    const main = mkPath(i % 2 ? '#b9aec5' : '#a99db5', 9, 0.95)
    const glint = mkPath('#f1ecf8', 1.8, 0.5)
    group.appendChild(shadow)
    group.appendChild(main)
    group.appendChild(glint)
    ribbonGroup.appendChild(group)
    ribbons.push({
      pts: [{ x: mouthX + (Math.random() - 0.5) * 34, y: mouthY }],
      x: mouthX + (Math.random() - 0.5) * 70,
      y: mouthY + Math.random() * 16,
      vx: (Math.random() - 0.5) * 260,
      vy: 30 + Math.random() * 160,
      phase: Math.random() * Math.PI * 2,
      shadow: shadow,
      main: main,
      glint: glint,
    })
  }

  const state = { level: 0.02, time: 0 }
  const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  let raf = 0
  let running = false
  let last = 0
  let lastDraw = 0
  let visible = true
  let ro = null

  function measure() {
    const stageRect = stage.getBoundingClientRect()
    if (!stageRect.width || !stageRect.height) return
    const mouth = root.querySelector('.vhs-mouth') || root.querySelector('.vhs-cassette')
    if (!mouth) return
    const mouthRect = mouth.getBoundingClientRect()
    mouthX = ((mouthRect.left + mouthRect.width / 2 - stageRect.left) / stageRect.width) * W
    mouthY = ((mouthRect.bottom - stageRect.top) / stageRect.height) * H
    mouthY = Math.max(80, Math.min(H - 160, mouthY))
    riseSpan = Math.max(80, FLOOR - (mouthY + 18))

    for (let i = 0; i < ribbons.length; i++) {
      const first = ribbons[i].pts[0]
      first.x = mouthX + (i - 2) * 11
      first.y = mouthY
    }
  }

  function noise(x, t, level) {
    const amount = Math.min(1, level * 6)
    return (
      (Math.sin(x * 0.018 + t * 0.9) * 9 +
        Math.sin(x * 0.047 - t * 0.55) * 5 +
        Math.sin(x * 0.009 + t * 0.27) * 13) *
      amount
    )
  }

  function edgeLift(x, level) {
    const dist = Math.min(x, W - x)
    const k = Math.max(0, level - 0.3)
    const falloff = Math.max(0, 1 - dist / 165)
    return -k * riseSpan * 0.62 * falloff * falloff
  }

  function topAt(x, t, level) {
    return Math.min(FLOOR + 14, Math.max(4, FLOOR - level * riseSpan + noise(x, t, level) + edgeLift(x, level)))
  }

  function poolPath(t, level) {
    let d = 'M 0 ' + H + ' L 0 ' + topAt(0, t, level).toFixed(1)
    for (let x = 20; x <= W; x += 20) d += ' L ' + x + ' ' + topAt(x, t, level).toFixed(1)
    return d + ' L ' + W + ' ' + H + ' Z'
  }

  function edgePath(t, level) {
    let d = 'M 0 ' + topAt(0, t, level).toFixed(1)
    for (let x = 20; x <= W; x += 20) d += ' L ' + x + ' ' + topAt(x, t, level).toFixed(1)
    return d
  }

  function pathFrom(points) {
    if (!points.length) return ''
    let d = 'M ' + points[0].x.toFixed(1) + ' ' + points[0].y.toFixed(1)
    for (let i = 1; i < points.length; i++) d += ' L ' + points[i].x.toFixed(1) + ' ' + points[i].y.toFixed(1)
    return d
  }

  function sidePath(side) {
    const lift = Math.max(0, state.level - 0.34)
    if (lift <= 0.01) return ''
    const edgeX = side === 'left' ? 16 : W - 16
    const poolTop = topAt(edgeX, state.time, state.level)
    const topY = Math.max(4, poolTop - lift * 260)
    let d = 'M ' + edgeX + ' ' + (H + 12)
    for (let i = 1; i <= 14; i++) {
      const y = H + 12 + (topY - (H + 12)) * (i / 14)
      const wobble = Math.sin(state.time * 0.8 + i * 0.9 + (side === 'left' ? 0 : 2.2)) * (5 + lift * 14)
      const x = edgeX + (side === 'left' ? wobble : -wobble)
      d += ' L ' + x.toFixed(1) + ' ' + y.toFixed(1)
    }
    return d
  }

  function advance(dt) {
    state.time += dt
    state.level = Math.min(1, state.level + dt / 24)

    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]
      r.vy += 1500 * dt
      r.vx += Math.sin(state.time * 2.1 + r.phase + i * 0.7) * 620 * dt
      r.x += r.vx * dt
      r.y += r.vy * dt

      const floor = topAt(r.x, state.time, state.level) + 4
      if (r.y >= floor) {
        r.y = floor
        r.vy = -Math.abs(r.vy) * (0.14 + Math.random() * 0.12)
        r.vx += (Math.random() - 0.5) * 780
        if (Math.abs(r.vx) > 460) r.vx = Math.sign(r.vx) * 460
      } else {
        r.vx *= 1 - Math.min(0.9, 0.35 * dt)
      }

      if (r.x < 24) {
        r.x = 24
        r.vx = Math.abs(r.vx) * 0.55
      } else if (r.x > W - 24) {
        r.x = W - 24
        r.vx = -Math.abs(r.vx) * 0.55
      }

      if (Math.random() < 0.04) r.vx += (Math.random() - 0.5) * 520

      const lastPoint = r.pts[r.pts.length - 1]
      const dx = r.x - lastPoint.x
      const dy = r.y - lastPoint.y
      if (dx * dx + dy * dy > 6) r.pts.push({ x: r.x, y: r.y })

      if (r.pts.length > 980) {
        const cut = Math.floor(r.pts.length * 0.72)
        const kept = []
        for (let k = 0; k < cut; k += 2) kept.push(r.pts[k])
        for (let k = cut; k < r.pts.length; k++) kept.push(r.pts[k])
        r.pts = kept
      }
    }
  }

  function draw() {
    const t = state.time
    const level = state.level

    const body = poolPath(t, level)
    pool.setAttribute('d', body)
    poolShade.setAttribute('d', body)
    poolEdge.setAttribute('d', edgePath(t, level))
    poolEdgeHi.setAttribute('d', edgePath(t, level))

    for (let i = 0; i < layerPaths.length; i++) {
      let d = ''
      for (let x = 0; x <= W; x += 25) {
        const y = topAt(x, t, level) + 16 + i * 19 + Math.sin(x * 0.045 + t * 0.5 + i * 1.3) * 5
        if (y < FLOOR - 2) d += (d ? ' L ' : 'M ') + x + ' ' + y.toFixed(1)
      }
      layerPaths[i].setAttribute('d', d)
    }

    for (let i = 0; i < coils.length; i++) {
      const x = 70 + (i / (coils.length - 1)) * 860 + Math.sin(t * 0.4 + i * 1.7) * 26
      const y = topAt(x, t, level) + 8 + Math.sin(i * 2.1) * 5
      const rx = 16 + (i % 5) * 6
      const ry = 4.5 + (i % 3) * 1.8
      const coil = coils[i]
      coil.setAttribute('cx', x.toFixed(1))
      coil.setAttribute('cy', y.toFixed(1))
      coil.setAttribute('rx', rx.toFixed(1))
      coil.setAttribute('ry', ry.toFixed(1))
      coil.setAttribute('transform', 'rotate(' + ((i * 31 + t * 10) % 180).toFixed(1) + ' ' + x.toFixed(1) + ' ' + y.toFixed(1) + ')')
      coil.setAttribute('opacity', y < FLOOR - 8 ? String(0.22 + (i % 3) * 0.05) : '0')
    }

    sideLeft.setAttribute('d', sidePath('left'))
    sideRight.setAttribute('d', sidePath('right'))

    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]
      const d = pathFrom(r.pts)
      r.shadow.setAttribute('d', d)
      r.main.setAttribute('d', d)
      r.glint.setAttribute('d', d)
    }
  }

  function tick(now) {
    if (!running) return
    if (!root.isConnected) {
      running = false
      return
    }
    raf = requestAnimationFrame(tick)
    if (!visible || document.hidden) {
      last = now
      return
    }
    if (now - lastDraw < 32) return
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016
    last = now
    lastDraw = now
    advance(dt)
    draw()
  }

  function start() {
    if (running || reduced) return
    running = true
    last = 0
    raf = requestAnimationFrame(tick)
  }

  function stop() {
    running = false
    cancelAnimationFrame(raf)
  }

  measure()

  if (reduced) {
    for (let i = 0; i < 260; i++) advance(1 / 30)
    state.level = 0.58
    state.time = 2.4
    draw()
    return function () {}
  }

  draw()
  start()

  const io =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(function (entries) {
          visible = Boolean(entries[0] && entries[0].isIntersecting)
          if (visible) start()
          else stop()
        })
  if (io) io.observe(root)

  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(function () {
      measure()
      draw()
    })
    ro.observe(stage)
  }

  return function () {
    stop()
    if (io) io.disconnect()
    if (ro) ro.disconnect()
  }
}
