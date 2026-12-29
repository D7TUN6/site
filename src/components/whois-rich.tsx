import { For, Show, createMemo, createSignal } from 'solid-js'
import { Minus, Plus, RotateCcw } from 'lucide-solid'
import { Portal } from 'solid-js/web'
import { useLightboxScroll } from '@/hooks/useLightboxScroll'

export type GraphItem = { label: string; href?: string; logo?: string; warn?: string }
export type GraphGroup = { title: string; items: GraphItem[] }
export type GenreNode = { name: string; children?: GenreNode[]; links?: string[]; tag?: boolean; dying?: boolean }

const BIO_IMG = '/media/image/bio'
export const LOGO = (slug: string) => `${BIO_IMG}/logos/${slug.includes('.') ? slug : `${slug}.svg`}`

function catLines(title: string): string[] {
  if (title.length <= 24) return [title]
  const parts = title.split(' / ')
  if (parts.length < 2) return [title]
  let split = 1
  let best = Infinity
  for (let i = 1; i < parts.length; i++) {
    const diff = Math.abs(parts.slice(0, i).join(' / ').length - parts.slice(i).join(' / ').length)
    if (diff < best) {
      best = diff
      split = i
    }
  }
  return [parts.slice(0, split).join(' / '), parts.slice(split).join(' / ')]
}

function catH(title: string): number {
  return catLines(title).length > 1 ? 42 : 26
}

const ICON_PATHS: Record<string, string[]> = {"helix": ["M12.968 4.97 4.364 0v3.55c0 .449.239.863.627 1.087l4.276 2.47zm5.339 3.083-3.7 2.138 4.86 2.807c.11-.19.17-.407.17-.633V9.552c0-.452-.241-.87-.633-1.096zm1.33 12.397c0-.449-.24-.863-.627-1.087l-4.253-2.456-3.7 2.137L19.637 24zm-13.92-4.49 3.7-2.137c-2.703-1.562-4.884-2.82-4.884-2.82a1.26 1.26 0 0 0-.17.632v2.813c0 .452.242.87.634 1.096zm-.287-1.252a.93.93 0 0 1 .343-.342l12.455-7.194-.01.007.786-.455c.392-.226.633-.643.633-1.096V2.815c0-.452-.241-.87-.633-1.096l-.765-.442a.944.944 0 0 1-.005 1.617l-.006.004-13.231 7.641a1.26 1.26 0 0 0-.633 1.096v2.813c0 .453.24.87.633 1.096l.72.416h.002a.944.944 0 0 1-.29-1.252m12.873-6.652a.945.945 0 0 1-.07 1.575l-.005.004-13.231 7.641a1.26 1.26 0 0 0-.633 1.096v2.813c0 .452.24.87.633 1.096l.765.442a.945.945 0 0 1 .01-1.62l12.456-7.194-.01.006.786-.454c.392-.226.633-.644.633-1.096V9.552c0-.453-.241-.87-.633-1.096l-.697-.403z"], "librewolf": ["M12 0C5.3726 0 0 5.3726 0 12s5.3726 12 12 12 12-5.3726 12-12A12 12 0 0 0 12 0m.0306 2.4174c2.539 0 4.7927.9097 6.619 2.6718.8799.849 1.47 1.654 1.9752 2.6953.6834 1.4085.96 2.6337.96 4.2503 0 2.1282-.6144 3.9841-1.891 5.7107-.3792.513-1.1202 1.2925-1.612 1.6955-1.3487 1.1057-3.068 1.8537-4.7739 2.0774-.5894.0772-1.982.0868-2.5232.0174v.0001c-1.681-.2156-3.2887-.8859-4.6919-1.9555-.4576-.3489-1.3163-1.213-1.6911-1.702-1.0497-1.3694-1.7025-2.9237-1.9179-4.5663-.0922-.7032-.0916-1.996.0011-2.6387.4635-3.213 2.4855-5.9688 5.389-7.3449 1.3505-.64 2.5868-.9111 4.1567-.9111m-.0315 1.4514c-1.4755-.0014-2.7693.3367-4.0497 1.0586-1.1657.6572-2.3708 1.8637-3.0308 3.0342-.486.862-.8417 1.8852-.9806 2.82-.091.613-.0929 1.8301-.0036 2.417.1786 1.1746.6241 2.3354 1.27 3.3091.3527.5317.3416.5259.6528.3479.5566-.3184.7018-.4726 1.005-1.0666.3546-.6946.7336-1.3016 1.0762-1.7232.3953-.4867.4496-.5732.648-1.0327.0997-.2312.2788-.5708.3978-.7546l.2165-.3341-.28-.2753c-.372-.3655-.6814-.7802-.7395-.991-.0595-.2152.0108-.3353.2902-.4967.2825-.1632.4845-.21 1.2396-.2877.3677-.0377.7668-.1069.8925-.1547.125-.0475.4988-.251.8305-.452.9577-.5807 1.0388-.6107 1.613-.5983.485.0106.4859.0103.7734-.1635.6026-.3642 1.4681-1.0215 2.607-1.9797.2183-.1838.4286-.328.4674-.3206.161.031.457.757.5019 1.2315.0272.2878-.0285.5725-.1992 1.018-.0466.1215-.068.2375-.0477.2577.0489.0486.2165-.1607.2165-.2703 0-.1397.0924-.1557.2182-.0377.0915.0859.1705.1105.3545.1105.201 0 .2507.0186.329.1232.1332.1775.1644.6616.0625.9682-.099.2983-.3986.6423-.6704.77-.2431.1143-.7354.5951-.9658.9432-.0882.1332-.2536.411-.3675.6172-.114.2063-.305.518-.4246.6925-.2354.3436-.437.823-.6316 1.5017-.1143.3987-.1238.5025-.1285 1.3918-.0057 1.0742-.0613 1.3378-.3518 1.6686-.3301.376-.6596 1.2018-.6873 1.7225-.0175.3286-.0682.649-.1401.8862-.0317.1045.0275.1032.38-.0079 1.027-.3237 1.8638-.7588 2.6718-1.3889.4296-.335 1.1722-1.0847 1.4835-1.4978.8445-1.1202 1.419-2.5235 1.5881-3.8785.0814-.6526.0342-2.0332-.0901-2.6325-.3293-1.5875-1.039-2.9284-2.1566-4.0759-.6968-.7154-1.3311-1.187-2.1473-1.5961-1.2384-.621-2.2994-.8718-3.6932-.8733m1.516 5.314-.6964.0976-.433.5544.6966-.0978z"], "libreoffice": ["M16.365 0a.597.597 0 00-.555.352.582.582 0 00.128.635l4.985 4.996a.605.605 0 00.635.133.59.59 0 00.363-.53V.577A.605.605 0 0021.335 0zM2.661 0a.59.59 0 00-.582.59v22.82a.59.59 0 00.582.59h18.67a.59.59 0 00.59-.59V8.716a.59.59 0 00-.17-.42L13.674.182a.59.59 0 00-.42-.181zm.59 1.184h9.754l7.733 7.77v13.863H3.251z"], "lmms": ["M1.714 0A1.71 1.71 0 000 1.714v20.572C0 23.236.765 24 1.714 24h20.572A1.71 1.71 0 0024 22.286V1.714A1.71 1.71 0 0022.286 0zM12 3l9 5.143v10.286l-3 1.714-3-1.714V15l3-1.714V9.857L12 6.43 6 9.857v3.429L9 15v3.429l-3 1.714-3-1.714V8.143Z"], "krita": ["M.652.76a.625.625 0 00-.5.246c-.352.448-.035.898.362 1.262.206.189 1.77 1.794 3.428 3.527a11.054 11.054 0 011.815-1.983C3.667 2.515 1.694 1.266 1.461 1.1 1.201.914.917.762.652.76zm5.105 3.052c1.848 1.148 3.786 2.332 4.693 2.84 1.469.821 3.758 2.684 4.092 4.434.535.466 2.182 1.916 2.596 2.413.698-.211 1.518.133 2.06 1.12.866 1.583.227 3.747-1.968 4.988a5.42 5.42 0 01-.296.267l.296-.267c1.14-1.468-.714-2.44-1.175-3.864a2.06 2.06 0 01-.11-.78c-.533-.282-2.11-1.452-2.795-1.965-1.801.16-4.207-1.773-5.35-3.08-.7-.802-2.32-2.517-3.858-4.123a11.052 11.052 0 00-2.046 6.393A11.052 11.052 0 1012.948 1.136c-2.64.004-5.19.954-7.19 2.676zm8.71 7.552c-.515.126-.968.831-1.118 1.306-.038.115-.04.303.066.342.802.592 1.556 1.168 2.4 1.7.162-.393.746-.963 1.096-1.2zm-11.53 1.639c.812 1.898 5.798 7.17 12.06 2.695a2.07 2.07 0 00.114.715c.46 1.42 2.36 2.427 1.238 3.89-2.135 1.364-5 1.201-6.989.528-3.558-1.204-5.914-4.332-6.424-7.828zm13.782.7a.771.771 0 00-.065.049c-.004.003-.008.008-.011.008.003-.003.007-.008.01-.008.024-.015.044-.034.066-.048z"]}

export function DepGraph(props: { groups: GraphGroup[]; title: string }) {
  const [hot, setHot] = createSignal<string | null>(null)
  const ROW_H = 22
  const CAT_GAP = 16
  const totalRows = () => props.groups.reduce((acc, g) => acc + g.items.length, 0)
  const height = () => totalRows() * ROW_H + props.groups.length * CAT_GAP + 24
  const W = 880
  const catX = 8
  const catW = 232
  const itemX = 284

  const layout = createMemo(() => {
    let yCursor = 12
    return props.groups.map((group) => {
      const startY = yCursor
      const items = group.items.map((item, i) => {
        const y = startY + i * ROW_H + 11
        return { ...item, y }
      })
      const midY = startY + Math.max(11, ((group.items.length - 1) * ROW_H) / 2 + 11)
      yCursor += group.items.length * ROW_H + CAT_GAP
      return { group, items, startY, midY }
    })
  })

  const dim = (title: string) => (hot() && hot() !== title ? 0.16 : 1)

  return (
    <div class="bio-graph-scroll">
      <svg class="bio-graph" viewBox={`0 0 ${W} ${height()}`} role="img" aria-label={props.title}>
        {layout().map(({ group, items, midY }) =>
          items.map((item) => (
            <path
              d={`M ${catX + catW} ${midY} C ${itemX - 46} ${midY}, ${itemX - 46} ${item.y}, ${itemX - 6} ${item.y}`}
              class="bio-graph-edge"
              opacity={dim(group.title)}
            />
          )),
        )}
        {layout().map(({ group, items, midY }) => (
          <>
            <g
              class="bio-graph-cat"
              opacity={dim(group.title)}
              onMouseEnter={() => setHot(group.title)}
              onMouseLeave={() => setHot(null)}
            >
              <rect x={catX} y={midY - catH(group.title) / 2} width={catW} height={catH(group.title)} rx={0} />
              {catLines(group.title).map((line, li) => (
                <text
                  x={catX + catW / 2}
                  y={midY + (li - (catLines(group.title).length - 1) / 2) * 15}
                  text-anchor="middle"
                  dominant-baseline="central"
                >
                  {line}
                </text>
              ))}
            </g>
            {items.map((item) => {
              const label = item.logo ? (
                <>
                  {ICON_PATHS[item.logo] ? (
                    ICON_PATHS[item.logo].map((d) => (
                      <path d={d} transform={`translate(${itemX} ${item.y - 9}) scale(0.75)`} fill="currentColor" />
                    ))
                  ) : (
                    <image href={LOGO(item.logo)} x={itemX} y={item.y - 9} width="18" height="18" />
                  )}
                  <text x={itemX + 24} y={item.y + 4}>
                    {item.label}
                    <Show when={item.warn}>
                      <tspan class="bio-graph-warn" dx="8">
                        {item.warn}
                      </tspan>
                    </Show>
                  </text>
                </>
              ) : (
                <text x={itemX} y={item.y + 4}>
                  {item.label}
                  <Show when={item.warn}>
                    <tspan class="bio-graph-warn" dx="8">
                      {item.warn}
                    </tspan>
                  </Show>
                </text>
              )
              return item.href ? (
                <g class="bio-graph-item" opacity={dim(group.title)}>
                  <a href={item.href} target="_blank" rel="noopener noreferrer">
                    {label}
                  </a>
                </g>
              ) : (
                <g class="bio-graph-item" opacity={dim(group.title)}>
                  {label}
                </g>
              )
            })}
          </>
        ))}
      </svg>
    </div>
  )
}


type GenreMapNode = {
  id: string
  kind: 'genre' | 'tag' | 'dying'
  parent: string | null
  links: string[]
  depth: number
  x: number
  y: number
  w: number
}

type GenreMapEdge = { from: string; to: string; link: boolean }

function buildGenreMap(tree: GenreNode[], decaying: GenreNode[]): { nodes: GenreMapNode[]; edges: GenreMapEdge[]; width: number; height: number } {
  const nodes = new Map<string, GenreMapNode>()
  const walk = (node: GenreNode, parent: string | null, depth: number) => {
    const existing = nodes.get(node.name)
    if (existing) {
      if (parent && existing.parent === null) existing.parent = parent
      for (const link of node.links ?? []) if (!existing.links.includes(link)) existing.links.push(link)
      return
    }
    nodes.set(node.name, {
      id: node.name,
      kind: node.dying ? 'dying' : node.tag ? 'tag' : 'genre',
      parent,
      links: node.links ?? [],
      depth,
      x: 0,
      y: 0,
      w: Math.min(190, Math.max(58, node.name.length * 6.6 + 16)),
    })
    for (const child of node.children ?? []) walk(child, node.name, depth + 1)
  }
  walk({ name: 'd7tun6', children: tree }, null, 0)
  let maxDepth = 0
  for (const node of nodes.values()) maxDepth = Math.max(maxDepth, node.depth)
  for (const dying of decaying) walk(dying, null, maxDepth + 1)

  const childrenOf = new Map<string, string[]>()
  for (const node of nodes.values()) {
    if (!node.parent) continue
    const list = childrenOf.get(node.parent) ?? []
    list.push(node.id)
    childrenOf.set(node.parent, list)
  }

  const GAP = 16
  const widths = new Map<string, number>()
  const widthOf = (id: string): number => {
    const cached = widths.get(id)
    if (cached !== undefined) return cached
    const node = nodes.get(id)!
    const kids = childrenOf.get(id) ?? []
    const kidWidth = kids.reduce((sum, kid) => sum + widthOf(kid), 0) + Math.max(0, kids.length - 1) * GAP
    const width = Math.max(node.w, kidWidth)
    widths.set(id, width)
    return width
  }
  const place = (id: string, start: number) => {
    const node = nodes.get(id)!
    const span = widthOf(id)
    node.x = start + span / 2
    node.y = 28 + node.depth * 88
    const kids = childrenOf.get(id) ?? []
    const kidWidth = kids.reduce((sum, kid) => sum + widthOf(kid), 0) + Math.max(0, kids.length - 1) * GAP
    let cursor = start + (span - kidWidth) / 2
    for (const kid of kids) {
      place(kid, cursor)
      cursor += widthOf(kid) + GAP
    }
  }
  let cursor = 0
  for (const node of [...nodes.values()]) {
    if (node.parent) continue
    if (cursor > 0) cursor += 96
    place(node.id, cursor)
    cursor += widthOf(node.id)
  }

  const edges: GenreMapEdge[] = []
  const seen = new Set<string>()
  for (const node of nodes.values()) {
    if (node.parent) edges.push({ from: node.parent, to: node.id, link: false })
    for (const target of node.links) {
      if (!nodes.has(target) || target === node.id) continue
      const key = [node.id, target].sort().join('|')
      if (seen.has(key)) continue
      seen.add(key)
      edges.push({ from: node.id, to: target, link: true })
    }
  }
  return {
    nodes: [...nodes.values()],
    edges,
    width: Math.ceil(cursor + 24),
    height: (maxDepth + 2) * 88 + 48,
  }
}

export function GenreMap(props: { tree: GenreNode[]; decaying: GenreNode[] }) {
  const [hot, setHot] = createSignal<string | null>(null)
  const [zoom, setZoom] = createSignal(1.4)
  const [dragging, setDragging] = createSignal(false)
  let drag: { x: number; y: number; left: number; top: number } | null = null
  const clampZoom = (value: number) => Math.max(0.5, Math.min(3, value))
  const zoomBy = (delta: number) => setZoom((value) => clampZoom(Math.round((value + delta) * 100) / 100))
  const map = createMemo(() => buildGenreMap(props.tree, props.decaying))
  const byId = createMemo(() => new Map(map().nodes.map((node) => [node.id, node])))
  const neighbors = createMemo(() => {
    const near = new Map<string, Set<string>>()
    const add = (a: string, b: string) => {
      if (!near.has(a)) near.set(a, new Set())
      near.get(a)!.add(b)
    }
    for (const edge of map().edges) {
      add(edge.from, edge.to)
      add(edge.to, edge.from)
    }
    return near
  })
  const near = (id: string) => {
    const current = hot()
    return !current || current === id || Boolean(neighbors().get(current)?.has(id))
  }
  const dim = (id: string) => (near(id) ? 1 : 0.14)
  const edgeDim = (edge: GenreMapEdge) => (!hot() || edge.from === hot() || edge.to === hot() ? 1 : 0.1)
  const path = (edge: GenreMapEdge) => {
    const from = byId().get(edge.from)!
    const to = byId().get(edge.to)!
    if (edge.link) {
      if (Math.abs(from.y - to.y) < 40) return `M ${from.x} ${from.y + 12} H ${to.x}`
      return `M ${from.x} ${from.y + 12} C ${from.x} ${from.y + 70}, ${to.x} ${to.y - 70}, ${to.x} ${to.y + 12}`
    }
    const start = from.y + 24
    const mid = (start + to.y) / 2
    return `M ${from.x} ${start} V ${mid} H ${to.x} V ${to.y}`
  }
  return (
    <>
      <div class="bio-genre-map-tools">
        <button type="button" class="shop-btn bio-genre-map-btn bio-genre-map-btn-symbol" aria-label="zoom out" onClick={() => zoomBy(-0.25)}>
          <Minus size={20} aria-hidden="true" />
        </button>
        <button type="button" class="shop-btn bio-genre-map-btn bio-genre-map-btn-symbol" aria-label="zoom in" onClick={() => zoomBy(0.25)}>
          <Plus size={20} aria-hidden="true" />
        </button>
        <button type="button" class="shop-btn bio-genre-map-btn" aria-label="reset zoom" onClick={() => setZoom(1.4)}>
          <RotateCcw size={16} aria-hidden="true" />
        </button>
        <span class="bio-genre-map-zoom">{Math.round(zoom() * 100)}%</span>
      </div>
      <div
        classList={{ 'bio-genre-map-viewport': true, 'is-dragging': dragging() }}
        style={`height:min(70vh, ${map().height}px)`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          // Only drag when the press starts on the map itself; presses on the
          // container (scrollbars, padding) stay native.
          if (!(e.target as Element).closest?.('svg.bio-genre-map')) return
          const el = e.currentTarget
          drag = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }
          el.setPointerCapture(e.pointerId)
          setDragging(true)
        }}
        onPointerMove={(e) => {
          if (!drag) return
          const el = e.currentTarget
          el.scrollLeft = drag.left - (e.clientX - drag.x)
          el.scrollTop = drag.top - (e.clientY - drag.y)
        }}
        onPointerUp={(e) => {
          drag = null
          setDragging(false)
          try {
            e.currentTarget.releasePointerCapture(e.pointerId)
          } catch {}
        }}
        onPointerCancel={() => {
          drag = null
          setDragging(false)
        }}
        onWheel={(e) => {
          if (!e.ctrlKey) return
          e.preventDefault()
          zoomBy(e.deltaY < 0 ? 0.25 : -0.25)
        }}
      >
      <svg
        class="bio-genre-map"
        style={`width:${map().width * zoom()}px;height:${map().height * zoom()}px`}
        viewBox={`0 0 ${map().width} ${map().height}`}
        role="img"
        aria-label="genre dependency map"
      >
        <For each={map().edges}>
          {(edge) => {
            const dying = byId().get(edge.from)!.kind === 'dying' || byId().get(edge.to)!.kind === 'dying'
            return (
              <path
                d={path(edge)}
                classList={{
                  'bio-genre-edge': true,
                  'bio-genre-edge-link': edge.link,
                  'is-dying': dying,
                }}
                fill="none"
                stroke={dying ? '#ff2d55' : edge.link ? '#c1a4ff' : '#b46cca'}
                stroke-width={edge.link ? 1 : 1.2}
                stroke-dasharray={edge.link || dying ? '3 4' : undefined}
                opacity={edgeDim(edge) * (dying ? 0.55 : 0.85)}
              />
            )
          }}
        </For>
        <For each={map().nodes}>
          {(node) => (
            <g
              classList={{
                'bio-genre-node': true,
                'is-tag': node.kind === 'tag',
                'is-dying': node.kind === 'dying',
                'is-hot': hot() === node.id,
              }}
              opacity={dim(node.id)}
              onMouseEnter={() => setHot(node.id)}
              onMouseLeave={() => setHot(null)}
            >
              <rect
                x={node.x - node.w / 2}
                y={node.y}
                width={node.w}
                height="24"
                fill={node.kind === 'tag' ? '#150d24' : '#0d0818'}
                stroke={node.kind === 'dying' ? '#ff2d55' : node.kind === 'tag' ? '#6b4a8a' : '#b46cca'}
                stroke-dasharray={node.kind === 'tag' || node.kind === 'dying' ? '2 3' : undefined}
              />
              <text
                class="bio-genre-label"
                x={node.x}
                y={node.y + 16}
                text-anchor="middle"
                fill={node.kind === 'dying' ? '#ff2d55' : node.kind === 'tag' ? '#c1a4ff' : '#f6f6ff'}
                font-size={node.kind === 'tag' ? '10' : '11'}
              >
                {node.id}
              </text>
            </g>
          )}
        </For>
      </svg>
      </div>
    </>
  )
}


export function LogoTree(props: { items: GraphItem[] }) {
  return (
    <ul class="bio-tree">
      <For each={props.items}>
        {(item) => (
          <li>
            <a class="bio-tree-link" href={item.href} target="_blank" rel="noopener noreferrer">
              <Show when={item.logo} fallback={<span class="bio-tree-dot" />}>
                <img
                  class={`bio-tree-logo${item.logo === 'nasm.png' ? ' bio-tree-logo-wide' : ''}`}
                  src={LOGO(item.logo!)}
                  alt=""
                  width="20"
                  height="20"
                  loading="lazy"
                />
              </Show>
              <span>{item.label}</span>
              <Show when={item.warn}>
                <span class="bio-tree-warn">{item.warn}</span>
              </Show>
            </a>
          </li>
        )}
      </For>
    </ul>
  )
}


export function BioFigure(props: { src: string; alt: string; caption?: string; wide?: boolean; tall?: boolean; interactive?: boolean }) {
  const [open, setOpen] = createSignal(false)
  const [index, setIndex] = createSignal(0)

  const photos = () => Array.from(document.querySelectorAll<HTMLImageElement>('.bio-figure img'))
  const shown = () => {
    const list = photos()
    const item = list[Math.max(0, Math.min(index(), list.length - 1))]
    return {
      src: item?.getAttribute('src') ?? props.src,
      alt: item?.alt || props.alt,
    }
  }
  const openAt = () => {
    const list = photos()
    const at = list.findIndex((img) => img.getAttribute('src') === props.src)
    setIndex(at >= 0 ? at : 0)
    setOpen(true)
  }
  const step = (delta: number) => {
    const total = photos().length
    if (total === 0) return
    setIndex((current) => (current + delta + total) % total)
  }
  const teleport = () => {
    const target = photos()[index()]
    setOpen(false)
    target?.closest('.bio-figure')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  useLightboxScroll(
    () => open(),
    () => photos().length,
    (delta) => step(delta),
  )

  return (
    <>
      <figure
        class={`bio-figure${props.wide ? ' bio-figure-wide' : ''}${props.tall ? ' bio-figure-tall' : ''}`}
        role={props.interactive === false ? undefined : 'button'}
        tabIndex={props.interactive === false ? undefined : 0}
        onClick={() => {
          if (props.interactive !== false) openAt()
        }}
        onKeyDown={(e) => {
          if (props.interactive === false) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            openAt()
          }
        }}
      >
        <img src={props.src} alt={props.alt} loading="lazy" />
        <Show when={props.caption}>
          <figcaption>{props.caption}</figcaption>
        </Show>
      </figure>
      <Show when={open()}>
        <Portal>
          <div
            class="shop-lightbox"
            ref={(el) => {
              el?.focus()
            }}
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label={shown().alt}
            onClick={(e) => {
              if (e.currentTarget === e.target) setOpen(false)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false)
              if (e.key === 'ArrowLeft') step(-1)
              if (e.key === 'ArrowRight') step(1)
            }}
          >
            <button type="button" class="overlay-close" aria-label="close" onClick={() => setOpen(false)}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
            <Show when={photos().length > 1}>
              <button
                type="button"
                class="shop-lightbox-arrow shop-lightbox-prev"
                aria-label="prev"
                onClick={() => step(-1)}
              >
                <svg
                  class="shop-lightbox-arrow-svg"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="square"
                  stroke-linejoin="miter"
                  aria-hidden="true"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <button
                type="button"
                class="shop-lightbox-arrow shop-lightbox-next"
                aria-label="next"
                onClick={() => step(1)}
              >
                <svg
                  class="shop-lightbox-arrow-svg"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2.5"
                  stroke-linecap="square"
                  stroke-linejoin="miter"
                  aria-hidden="true"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </Show>
            <img class="shop-lightbox-img" src={shown().src} alt={shown().alt} />
            <button type="button" class="shop-btn bio-lightbox-teleport" onClick={teleport}>
              teleport
            </button>
          </div>
        </Portal>
      </Show>
    </>
  )
}

