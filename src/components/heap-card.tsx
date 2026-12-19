import { Show, createEffect, createSignal, onCleanup } from 'solid-js'
import { getHeapBlock, getHexAddr, HEAP_BLOCKS, sectorLabel } from '@/lib/heap'
import type { BlogPostEntry } from '@/types/content'

type HeapSource = Pick<BlogPostEntry, 'slug' | 'title' | 'publishedAt' | 'excerpt'>

// Grid columns mirror the .heap-grid breakpoints in blog.css (5 / 3 / 2).
function heapCols(): number {
  if (typeof window === 'undefined') return 5
  const w = window.innerWidth
  return w <= 620 ? 2 : w <= 900 ? 3 : 5
}

export function HeapCard(props: {
  post: HeapSource
  index: number
  href: string
  animate?: boolean
  onClick: (e: MouseEvent) => void
}) {
  const block = () => getHeapBlock(props.post)
  // Row within the current sector (index is global; sectors are HEAP_BLOCKS
  // cards), so the entrance animation drops one grid line per cycle.
  const row = () => Math.floor((props.index % HEAP_BLOCKS) / heapCols())
  return (
    <a
      class={`blog-card heap-card${props.animate === false ? '' : ' card-entering'}`}
      href={props.href}
      onClick={(e) => props.onClick(e)}
      style={{ '--card-row': String(row()), '--card-height': `${block().height}px` }}
      onAnimationEnd={(e) => {
        if (e.animationName === 'heap-tetris-drop') {
          const el = e.currentTarget
          el.classList.remove('card-entering')
          el.classList.add('card-landed')
        }
      }}
    >
      <span class="heap-addr">{getHexAddr(props.post.slug)}</span>
      <time class="heap-date">{props.post.publishedAt}</time>
      <span class="heap-title">{props.post.title}</span>
      <span class="heap-size">size: {block().size}</span>
    </a>
  )
}

export function HeapControl(props: { filledBlocks: number; sector: number; hasMore: boolean; onAllocate: () => void }) {
  const [ready, setReady] = createSignal(false)
  // The allocate button appears only after the latest sector's drop
  // animation has finished (one line per 0.3s cycle + landing time).
  createEffect(() => {
    void props.sector
    void props.filledBlocks
    setReady(false)
    const rows = Math.max(1, Math.ceil(Math.max(1, props.filledBlocks) / heapCols()))
    const timer = window.setTimeout(() => setReady(true), rows * 300 + 500)
    onCleanup(() => window.clearTimeout(timer))
  })
  return (
    <div class="heap-control">
      <Show when={props.hasMore && ready()}>
        <button type="button" class="heap-cmd" onClick={() => props.onAllocate()}>
          [ allocate_heap_{sectorLabel(props.sector)} ]
        </button>
      </Show>
      <div class="heap-status">
        heap_status: {props.filledBlocks}/{HEAP_BLOCKS} blocks filled <span class="heap-status-sep">|</span> status:{' '}
        {props.hasMore ? 'ready_for_allocation' : 'heap_exhausted'}
      </div>
    </div>
  )
}
