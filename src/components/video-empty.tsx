import { onCleanup, onMount } from 'solid-js'
import { mountVhsEmpty, vhsEmptyMarkup } from '@/lib/vhs-empty.js'

export function VideoEmptyState() {
  let root: HTMLDivElement | undefined

  onMount(() => {
    if (!root) return
    onCleanup(mountVhsEmpty(root))
  })

  return <div ref={root} class="video-empty" role="status" aria-label="no video streams" innerHTML={vhsEmptyMarkup()} />
}
