import { onCleanup, onMount } from 'solid-js'
import { mountErrorCube } from '@/lib/shop-placeholder.js'

export function EmptyCube(props: { class?: string }) {
  let root: HTMLDivElement | undefined
  onMount(() => {
    if (root) onCleanup(mountErrorCube(root))
  })
  return (
    <div ref={root} classList={{ 'empty-cube': true, [props.class ?? '']: Boolean(props.class) }}>
      <canvas aria-hidden="true" />
    </div>
  )
}
