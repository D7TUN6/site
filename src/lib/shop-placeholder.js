/* Shop cover placeholder: a low-poly shopping cart with the Garry's Mod
 * purple/black cube inside, drawn on a canvas so the model can turn without
 * thousands of DOM nodes. Low performance tiers get a flickering torn-bag
 * glitch icon instead (toggled in CSS).
 */

const CART = [64, 48, 104]
const CART_HI = [124, 92, 200]
const CART_LO = [30, 22, 48]
const METAL = [84, 74, 104]
const WHEEL = [20, 16, 28]
const WHEEL_RIM = [122, 90, 192]
const CUBE_A = [168, 88, 255]
const CUBE_B = [10, 6, 16]
const CUBE_EDGE = [232, 204, 255]

const BAG_PATH =
  'M28 42 L92 42 L88 54 L82 60 L90 68 L84 76 L92 84 L86 92 L78 86 L70 100 L62 92 L54 100 L46 92 L38 100 L32 90 Z'

export function shopPlaceholderMarkup() {
  const layer = (cls) =>
    '<g class="' + cls + '">' +
    '<path d="M36 40 C36 20 84 20 84 40" />' +
    '<path d="' + BAG_PATH + '" />' +
    '</g>'

  return (
    '<canvas class="shop-placeholder-canvas" aria-hidden="true"></canvas>' +
    '<span class="shop-placeholder-grid" aria-hidden="true"></span>' +
    '<svg class="shop-glitch-bag" viewBox="0 0 120 120" aria-hidden="true">' +
    layer('shop-glitch-r') +
    layer('shop-glitch-c') +
    layer('shop-glitch-b') +
    '<g class="shop-glitch-main">' +
    '<path class="bag-handle" d="M36 40 C36 20 84 20 84 40" />' +
    '<path class="bag-body" d="' + BAG_PATH + '" />' +
    '<path class="bag-tear" d="M88 54 L76 64 L82 74 L70 82" />' +
    '<path class="bag-tear" d="M62 92 L66 78 L58 70" />' +
    '<rect class="bag-bar" x="18" y="58" width="84" height="4" />' +
    '</g>' +
    '</svg>'
  )
}

function buildCart() {
  const verts = []
  const faces = []

  function V(x, y, z, group) {
    verts.push({ x: x, y: y, z: z, g: group || 'cart' })
    return verts.length - 1
  }

  function F(a, b, c, d, color, group) {
    faces.push({ v: [a, b, c, d], color: color, g: group || 'cart' })
  }

  function box(cx, cy, cz, sx, sy, sz, color, group) {
    const x0 = cx - sx / 2
    const x1 = cx + sx / 2
    const y0 = cy - sy / 2
    const y1 = cy + sy / 2
    const z0 = cz - sz / 2
    const z1 = cz + sz / 2
    const i0 = V(x0, y0, z0, group)
    const i1 = V(x1, y0, z0, group)
    const i2 = V(x1, y1, z0, group)
    const i3 = V(x0, y1, z0, group)
    const i4 = V(x0, y0, z1, group)
    const i5 = V(x1, y0, z1, group)
    const i6 = V(x1, y1, z1, group)
    const i7 = V(x0, y1, z1, group)
    F(i4, i5, i6, i7, color, group)
    F(i1, i0, i3, i2, color, group)
    F(i0, i4, i7, i3, color, group)
    F(i5, i1, i2, i6, color, group)
    F(i0, i1, i5, i4, color, group)
    F(i3, i7, i6, i2, color, group)
  }

  function bar(p1, p2, thickness, color, group) {
    const dx = p2[0] - p1[0]
    const dy = p2[1] - p1[1]
    const dz = p2[2] - p1[2]
    const len = Math.hypot(dx, dy, dz) || 1
    const ux = dx / len
    const uy = dy / len
    const uz = dz / len

    let ax = 0
    let ay = 1
    let az = 0
    if (Math.abs(uy) > 0.9) {
      ax = 1
      ay = 0
      az = 0
    }

    let cx = uy * az - uz * ay
    let cy = uz * ax - ux * az
    let cz = ux * ay - uy * ax
    const cl = Math.hypot(cx, cy, cz) || 1
    cx /= cl
    cy /= cl
    cz /= cl

    const vx = uy * cz - uz * cy
    const vy = uz * cx - ux * cz
    const vz = ux * cy - uy * cx

    const h = thickness / 2
    function corners(p) {
      return [
        [p[0] + (cx + vx) * h, p[1] + (cy + vy) * h, p[2] + (cz + vz) * h],
        [p[0] + (cx - vx) * h, p[1] + (cy - vy) * h, p[2] + (cz - vz) * h],
        [p[0] + (-cx - vx) * h, p[1] + (-cy - vy) * h, p[2] + (-cz - vz) * h],
        [p[0] + (-cx + vx) * h, p[1] + (-cy + vy) * h, p[2] + (-cz + vz) * h],
      ]
    }

    const a = corners(p1)
    const b = corners(p2)
    const ia = [
      V(a[0][0], a[0][1], a[0][2], group),
      V(a[1][0], a[1][1], a[1][2], group),
      V(a[2][0], a[2][1], a[2][2], group),
      V(a[3][0], a[3][1], a[3][2], group),
    ]
    const ib = [
      V(b[0][0], b[0][1], b[0][2], group),
      V(b[1][0], b[1][1], b[1][2], group),
      V(b[2][0], b[2][1], b[2][2], group),
      V(b[3][0], b[3][1], b[3][2], group),
    ]
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      F(ia[i], ia[j], ib[j], ib[i], color, group)
    }
    F(ia[0], ia[1], ia[2], ia[3], color, group)
    F(ib[0], ib[3], ib[2], ib[1], color, group)
  }

  // Basket: three rims plus corner posts and a few vertical wires.
  const topY = 0.64
  const midY = 0.36
  const botY = 0.08
  const topX = 0.66
  const topZ = 0.46
  const midX = 0.6
  const midZ = 0.41
  const botX = 0.54
  const botZ = 0.36

  function rim(y, x, z, t, color) {
    bar([-x, y, -z], [x, y, -z], t, color)
    bar([x, y, -z], [x, y, z], t, color)
    bar([x, y, z], [-x, y, z], t, color)
    bar([-x, y, z], [-x, y, -z], t, color)
  }

  rim(topY, topX, topZ, 0.05, CART_HI)
  rim(midY, midX, midZ, 0.035, CART)
  rim(botY, botX, botZ, 0.045, CART)

  const corners = [
    [-topX, topZ, -botX, botZ],
    [topX, topZ, botX, botZ],
    [topX, -topZ, botX, -botZ],
    [-topX, -topZ, -botX, -botZ],
  ]
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i]
    bar([c[0], topY, c[1]], [c[2], botY, c[3]], 0.045, CART)
  }

  bar([0, topY, topZ], [0, botY, botZ], 0.035, CART)
  bar([0, topY, -topZ], [0, botY, -botZ], 0.035, CART)
  bar([-topX, topY, 0], [-botX, botY, 0], 0.035, CART)
  bar([topX, topY, 0], [botX, botY, 0], 0.035, CART)

  for (let i = -1; i <= 1; i++) {
    bar([-botX, botY, i * botZ * 0.55], [botX, botY, i * botZ * 0.55], 0.025, CART)
    bar([i * botX * 0.55, botY, -botZ], [i * botX * 0.55, botY, botZ], 0.025, CART)
  }

  // Handle.
  const hx = 0.54
  const hz = -0.44
  const hx2 = 0.42
  const hy2 = 1.06
  const hz2 = -0.66
  bar([-hx, topY, hz], [-hx2, hy2, hz2], 0.055, CART_HI)
  bar([hx, topY, hz], [hx2, hy2, hz2], 0.055, CART_HI)
  bar([-hx2, hy2, hz2], [hx2, hy2, hz2], 0.06, CART_HI)
  bar([-hx2, hy2 - 0.16, hz2 + 0.01], [hx2, hy2 - 0.16, hz2 + 0.01], 0.04, CART)

  // Chassis and legs.
  box(0, -0.02, 0, 1.16, 0.1, 0.8, CART_LO)
  box(0, -0.02, 0.4, 1.2, 0.12, 0.06, METAL)
  const legX = 0.54
  const legZ = 0.34
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sz = -1; sz <= 1; sz += 2) {
      bar([sx * legX, -0.06, sz * legZ], [sx * 0.62, -0.3, sz * legZ], 0.06, METAL)
    }
  }

  // Wheels: low-poly cylinders with their axis along x.
  function wheel(cx, cy, cz, radius, width) {
    const segments = 8
    const ia = []
    const ib = []
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2
      const y = cy + Math.cos(angle) * radius
      const z = cz + Math.sin(angle) * radius
      ia.push(V(cx - width / 2, y, z, 'cart'))
      ib.push(V(cx + width / 2, y, z, 'cart'))
    }
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      F(ia[i], ia[j], ib[j], ib[i], WHEEL, 'cart')
    }
    const capA = V(cx - width / 2, cy, cz, 'cart')
    const capB = V(cx + width / 2, cy, cz, 'cart')
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments
      F(capA, ia[i], ia[j], ia[i], WHEEL_RIM, 'cart')
      F(capB, ib[j], ib[i], ib[j], WHEEL_RIM, 'cart')
    }
  }

  wheel(-0.62, -0.3, 0.34, 0.15, 0.1)
  wheel(0.62, -0.3, 0.34, 0.15, 0.1)
  wheel(-0.62, -0.3, -0.34, 0.15, 0.1)
  wheel(0.62, -0.3, -0.34, 0.15, 0.1)

  // Garry's Mod cube: 2x2 purple/black checker on every face, neon edges.
  function cube(cx, cy, cz, half) {
    const x0 = cx - half
    const x1 = cx + half
    const y0 = cy - half
    const y1 = cy + half
    const z0 = cz - half
    const z1 = cz + half

    function quad(axis, fixed, a0, a1, b0, b1, color) {
      let p0
      let p1
      let p2
      let p3
      if (axis === 'z') {
        p0 = [a0, b0, fixed]
        p1 = [a1, b0, fixed]
        p2 = [a1, b1, fixed]
        p3 = [a0, b1, fixed]
      } else if (axis === 'x') {
        p0 = [fixed, b0, a0]
        p1 = [fixed, b0, a1]
        p2 = [fixed, b1, a1]
        p3 = [fixed, b1, a0]
      } else {
        p0 = [a0, fixed, b0]
        p1 = [a1, fixed, b0]
        p2 = [a1, fixed, b1]
        p3 = [a0, fixed, b1]
      }
      F(
        V(p0[0], p0[1], p0[2], 'cube'),
        V(p1[0], p1[1], p1[2], 'cube'),
        V(p2[0], p2[1], p2[2], 'cube'),
        V(p3[0], p3[1], p3[2], 'cube'),
        color,
        'cube',
      )
    }

    const planes = [
      ['z', z1, x0, x1, y0, y1],
      ['z', z0, x0, x1, y0, y1],
      ['x', x1, z0, z1, y0, y1],
      ['x', x0, z0, z1, y0, y1],
      ['y', y1, x0, x1, z0, z1],
      ['y', y0, x0, x1, z0, z1],
    ]
    for (let p = 0; p < planes.length; p++) {
      const plane = planes[p]
      const axis = plane[0]
      const fixed = plane[1]
      const aMin = plane[2]
      const aMax = plane[3]
      const bMin = plane[4]
      const bMax = plane[5]
      const aMid = (aMin + aMax) / 2
      const bMid = (bMin + bMax) / 2
      for (let i = 0; i < 2; i++) {
        for (let j = 0; j < 2; j++) {
          const a0 = i === 0 ? aMin : aMid
          const a1 = i === 0 ? aMid : aMax
          const b0 = j === 0 ? bMin : bMid
          const b1 = j === 0 ? bMid : bMax
          quad(axis, fixed, a0, a1, b0, b1, (i + j) % 2 === 0 ? CUBE_A : CUBE_B)
        }
      }
    }

    const points = [
      [x0, y0, z0],
      [x1, y0, z0],
      [x1, y1, z0],
      [x0, y1, z0],
      [x0, y0, z1],
      [x1, y0, z1],
      [x1, y1, z1],
      [x0, y1, z1],
    ]
    const edges = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ]
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i]
      bar(points[e[0]], points[e[1]], 0.022, CUBE_EDGE, 'cube')
    }
  }

  cube(0, 0.42, 0, 0.24)

  return { verts: verts, faces: faces }
}

export function mountShopPlaceholder(root) {
  const canvas = root.querySelector('.shop-placeholder-canvas')
  if (!canvas) return function () {}
  const ctx = canvas.getContext('2d')
  if (!ctx) return function () {}

  const geometry = buildCart()
  const verts = geometry.verts
  const faces = geometry.faces
  const projected = new Array(verts.length)
  const depths = new Float32Array(faces.length)
  const order = []
  for (let i = 0; i < faces.length; i++) order.push(i)

  const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const light = normalize(-0.38, 0.78, 0.5)
  const pitch = 0.34

  let yaw = 0.55
  let cubeYaw = 0.2
  let running = false
  let visible = true
  let raf = 0
  let last = 0
  let lastDraw = 0
  let lastW = 0
  let lastH = 0

  function normalize(x, y, z) {
    const length = Math.hypot(x, y, z) || 1
    return [x / length, y / length, z / length]
  }

  function lowTier() {
    const classes = document.documentElement.classList
    return classes.contains('tier-0') || classes.contains('tier-1')
  }

  function resize() {
    const rect = root.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(rect.width * dpr)
    const height = Math.round(rect.height * dpr)
    if (width === lastW && height === lastH) return
    lastW = width
    lastH = height
    canvas.width = width
    canvas.height = height
  }

  function render() {
    resize()
    if (!canvas.width || !canvas.height) return

    ctx.setTransform(canvas.width / 200, 0, 0, canvas.height / 200, 0, 0)
    ctx.clearRect(0, 0, 200, 200)

    const glow = ctx.createRadialGradient(100, 118, 8, 100, 118, 120)
    glow.addColorStop(0, 'rgba(96, 52, 190, 0.28)')
    glow.addColorStop(0.55, 'rgba(52, 26, 104, 0.12)')
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 200, 200)

    ctx.save()
    ctx.translate(100, 158)
    ctx.scale(1, 0.26)
    ctx.beginPath()
    ctx.arc(0, 0, 58, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'
    ctx.fill()
    ctx.restore()

    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const cp = Math.cos(pitch)
    const sp = Math.sin(pitch)
    const cc = Math.cos(cubeYaw)
    const cs = Math.sin(cubeYaw)

    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]
      let x = v.x
      let y = v.y
      let z = v.z

      if (v.g === 'cube') {
        const rx = x * cc - z * cs
        const rz = x * cs + z * cc
        x = rx
        z = rz
      }

      const rx = x * cy - z * sy
      const rz = x * sy + z * cy
      const ry = y * cp - rz * sp
      const rz2 = y * sp + rz * cp
      const perspective = 1 / Math.max(0.55, 1 - rz2 * 0.12)
      projected[i] = {
        x: 100 + rx * 74 * perspective,
        y: 112 - ry * 74 * perspective,
        z: rz2,
        wx: rx,
        wy: ry,
        wz: rz2,
      }
    }

    for (let i = 0; i < faces.length; i++) {
      const indices = faces[i].v
      let depth =
        (projected[indices[0]].z + projected[indices[1]].z + projected[indices[2]].z + projected[indices[3]].z) / 4
      // Lift the neon edge bars a hair above their faces: they are coplanar,
      // and without the bias the painter's sort flickers them in and out.
      if (faces[i].color === CUBE_EDGE) depth -= 0.04
      depths[i] = depth
    }
    order.sort((a, b) => depths[a] - depths[b])

    for (let k = 0; k < order.length; k++) {
      const face = faces[order[k]]
      const p0 = projected[face.v[0]]
      const p1 = projected[face.v[1]]
      const p2 = projected[face.v[2]]
      const p3 = projected[face.v[3]]
      if (!p0 || !p1 || !p2 || !p3) continue
      const ax = p1.wx - p0.wx
      const ay = p1.wy - p0.wy
      const az = p1.wz - p0.wz
      const bx = p2.wx - p0.wx
      const by = p2.wy - p0.wy
      const bz = p2.wz - p0.wz
      let nx = ay * bz - az * by
      let ny = az * bx - ax * bz
      let nz = ax * by - ay * bx
      const nl = Math.hypot(nx, ny, nz) || 1
      nx /= nl
      ny /= nl
      nz /= nl
      const dot = Math.abs(nx * light[0] + ny * light[1] + nz * light[2])
      const shade = 0.28 + 0.72 * dot
      const color = face.color
      const r = Math.min(255, (color[0] * shade + color[0] * 0.12) | 0)
      const g = Math.min(255, (color[1] * shade + color[1] * 0.12) | 0)
      const b = Math.min(255, (color[2] * shade + color[2] * 0.12) | 0)
      ctx.beginPath()
      ctx.moveTo(p0.x, p0.y)
      ctx.lineTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.lineTo(p3.x, p3.y)
      ctx.closePath()
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')'
      ctx.fill()
      ctx.strokeStyle = 'rgba(8, 4, 16, 0.26)'
      ctx.lineWidth = 0.5
      ctx.stroke()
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
    if (now - lastDraw < 33) return
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016
    last = now
    lastDraw = now
    yaw += dt * 0.8
    cubeYaw += dt * 1.5
    render()
  }

  function start() {
    if (running || reduced || lowTier()) return
    running = true
    last = 0
    raf = requestAnimationFrame(tick)
  }

  function stop() {
    running = false
    cancelAnimationFrame(raf)
  }

  resize()
  render()

  if (reduced) {
    return function () {}
  }

  start()

  const ro =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(function () {
          resize()
          if (!running) render()
        })
  if (ro) ro.observe(root)

  const io =
    typeof IntersectionObserver === 'undefined'
      ? null
      : new IntersectionObserver(function (entries) {
          visible = Boolean(entries[0] && entries[0].isIntersecting)
          if (visible) start()
          else stop()
        })
  if (io) io.observe(root)

  const mo =
    typeof MutationObserver === 'undefined'
      ? null
      : new MutationObserver(function () {
          if (lowTier()) stop()
          else if (visible) start()
        })
  if (mo) mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

  return function () {
    stop()
    if (ro) ro.disconnect()
    if (io) io.disconnect()
    if (mo) mo.disconnect()
  }
}

/* Standalone Garry's Mod style error cube for empty states: the same
 * purple/black checker cube with neon edges, without the cart and wheels,
 * filling its container. Falls back to a static checker square if the canvas
 * context is unavailable.
 */
export function mountErrorCube(root) {
  const canvas = root.querySelector('canvas')
  if (!canvas) return function () {}
  const ctx = canvas.getContext('2d')
  if (!ctx) return function () {}

  const geometry = buildCart()
  const verts = geometry.verts
  const faces = geometry.faces.filter((face) => face.g === 'cube')
  const projected = new Array(verts.length)
  const light = normalize(-0.38, 0.78, 0.5)
  const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  let cubeYaw = 0.2
  let yaw = 0.55
  let running = false
  let visible = true
  let raf = 0
  let last = 0
  let lastDraw = 0
  let lastW = 0
  let lastH = 0

  function normalize(x, y, z) {
    const length = Math.hypot(x, y, z) || 1
    return [x / length, y / length, z / length]
  }

  function resize() {
    const rect = root.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.round(rect.width * dpr)
    const height = Math.round(rect.height * dpr)
    if (width === lastW && height === lastH) return
    lastW = width
    lastH = height
    canvas.width = width
    canvas.height = height
  }

  function render() {
    resize()
    if (!canvas.width || !canvas.height) return
    const unit = Math.min(canvas.width, canvas.height) / 200
    ctx.setTransform(unit, 0, 0, unit, (canvas.width - 200 * unit) / 2, (canvas.height - 200 * unit) / 2)
    ctx.clearRect(0, 0, 200, 200)

    const glow = ctx.createRadialGradient(100, 100, 10, 100, 100, 100)
    glow.addColorStop(0, 'rgba(96, 52, 190, 0.30)')
    glow.addColorStop(0.6, 'rgba(52, 26, 104, 0.12)')
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, 200, 200)

    const cy = Math.cos(yaw)
    const sy = Math.sin(yaw)
    const cc = Math.cos(cubeYaw)
    const cs = Math.sin(cubeYaw)
    const cp = Math.cos(0.32)
    const sp = Math.sin(0.32)

    for (let i = 0; i < verts.length; i++) {
      const v = verts[i]
      let x = v.x
      let y = v.y - 0.42
      let z = v.z
      const rx0 = x * cc - z * cs
      const rz0 = x * cs + z * cc
      x = rx0
      z = rz0
      const rx = x * cy - z * sy
      const rz = x * sy + z * cy
      const ry = y * cp - rz * sp
      const rz2 = y * sp + rz * cp
      const perspective = 1 / Math.max(0.55, 1 - rz2 * 0.12)
      projected[i] = {
        x: 100 + rx * 190 * perspective,
        y: 100 - ry * 190 * perspective,
        z: rz2,
        wx: rx,
        wy: ry,
        wz: rz2,
      }
    }

    const meta = faces.map((face) => {
      const p0 = projected[face.v[0]]
      const p1 = projected[face.v[1]]
      const p2 = projected[face.v[2]]
      const p3 = projected[face.v[3]]
      const ax = p1.wx - p0.wx
      const ay = p1.wy - p0.wy
      const az = p1.wz - p0.wz
      const bx = p2.wx - p0.wx
      const by = p2.wy - p0.wy
      const bz = p2.wz - p0.wz
      let nx = ay * bz - az * by
      let ny = az * bx - ax * bz
      let nz = ax * by - ay * bx
      const nl = Math.hypot(nx, ny, nz) || 1
      nx /= nl
      ny /= nl
      nz /= nl
      // The cube is centred on the origin, so the face centroid tells us
      // which way is outward no matter how the vertices were wound.
      const cx = (p0.wx + p1.wx + p2.wx + p3.wx) / 4
      const cy = (p0.wy + p1.wy + p2.wy + p3.wy) / 4
      const cz = (p0.wz + p1.wz + p2.wz + p3.wz) / 4
      const outward = nx * cx + ny * cy + nz * cz >= 0 ? 1 : -1
      return {
        face,
        nx: nx * outward,
        ny: ny * outward,
        nz: nz * outward,
        depth: (p0.z + p1.z + p2.z + p3.z) / 4,
      }
    })
    // +z points at the viewer, so an outward normal with positive z is front.
    const visible = meta.filter((entry) => entry.nz > 0)
    const solids = visible.filter((entry) => entry.face.color !== CUBE_EDGE).sort((a, b) => a.depth - b.depth)

    const drawFace = (entry) => {
      const face = entry.face
      const p0 = projected[face.v[0]]
      const p1 = projected[face.v[1]]
      const p2 = projected[face.v[2]]
      const p3 = projected[face.v[3]]
      const dot = Math.abs(entry.nx * light[0] + entry.ny * light[1] + entry.nz * light[2])
      const shade = 0.28 + 0.72 * dot
      const color = face.color
      const r = Math.min(255, (color[0] * shade + color[0] * 0.12) | 0)
      const g = Math.min(255, (color[1] * shade + color[1] * 0.12) | 0)
      const b = Math.min(255, (color[2] * shade + color[2] * 0.12) | 0)
      ctx.beginPath()
      ctx.moveTo(p0.x, p0.y)
      ctx.lineTo(p1.x, p1.y)
      ctx.lineTo(p2.x, p2.y)
      ctx.lineTo(p3.x, p3.y)
      ctx.closePath()
      ctx.fillStyle = 'rgb(' + r + ',' + g + ',' + b + ')'
      ctx.fill()
      ctx.strokeStyle = 'rgba(8, 4, 16, 0.26)'
      ctx.lineWidth = 0.5
      ctx.stroke()
    }

    solids.forEach(drawFace)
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
    if (now - lastDraw < 33) return
    const dt = last ? Math.min(0.06, (now - last) / 1000) : 0.016
    last = now
    lastDraw = now
    yaw += dt * 0.8
    cubeYaw += dt * 1.5
    render()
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

  resize()
  render()
  if (reduced) return function () {}
  start()

  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { resize(); if (!running) render() })
  if (ro) ro.observe(root)
  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    visible = Boolean(entries[0] && entries[0].isIntersecting)
    if (visible) start()
    else stop()
  })
  if (io) io.observe(root)
  return function () {
    stop()
    if (ro) ro.disconnect()
    if (io) io.disconnect()
  }
}
