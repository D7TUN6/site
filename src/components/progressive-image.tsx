import { createSignal } from 'solid-js'

// Lazy image with a fast skeleton: the placeholder paints immediately, the
// real (already compressed) file is fetched only when it nears the viewport.
export function ProgressiveImage(props: {
  src: string
  alt: string
  class?: string
  imgClass?: string
  preview?: string
  width?: number
  height?: number
  eager?: boolean
}) {
  const [loaded, setLoaded] = createSignal(false)
  return (
    <span
      classList={{ 'progressive-image': true, 'is-loaded': loaded(), [props.class ?? '']: Boolean(props.class) }}
    >
      <span
        class="progressive-image-skeleton"
        style={props.preview ? `background-image:url(${props.preview})` : undefined}
        aria-hidden="true"
      />
      <img
        class={props.imgClass}
        src={props.src}
        alt={props.alt}
        width={props.width}
        height={props.height}
        loading={props.eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
      />
    </span>
  )
}
