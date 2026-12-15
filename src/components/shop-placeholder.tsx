import { Show, createEffect, createSignal, on, onCleanup, onMount } from 'solid-js'
import { cssUrl } from '@/lib/media'
import { mountShopPlaceholder, shopPlaceholderMarkup } from '@/lib/shop-placeholder.js'
import type { ShopProduct } from '@/types/shop'

export function ShopPlaceholder(props: { class?: string; overlay?: boolean }) {
  let root: HTMLDivElement | undefined

  onMount(() => {
    if (!root) return
    onCleanup(mountShopPlaceholder(root))
  })

  const cls = () =>
    `shop-placeholder${props.overlay ? ' shop-placeholder-overlay' : ''}${props.class ? ` ${props.class}` : ''}`

  return <div ref={root} class={cls()} innerHTML={shopPlaceholderMarkup()} aria-hidden="true" />
}

export function ShopCover(props: { product: ShopProduct; alt: string }) {
  const [failed, setFailed] = createSignal(false)
  const preview = () => props.product.coverPreviewUrl || props.product.coverUrl || ''
  const src = () => props.product.coverUrl || props.product.coverPreviewUrl || ''

  return (
    <Show when={src() && !failed()} fallback={<ShopPlaceholder class="shop-cover shop-cover-empty" />}>
      <div class="progressive-cover shop-cover" style={{ 'background-image': cssUrl(preview() || src()) }}>
        <img
          class="shop-cover-img"
          src={src()}
          alt={props.alt}
          loading="lazy"
          decoding="async"
          onLoad={(e) => e.currentTarget.classList.add('loaded')}
          onError={() => setFailed(true)}
        />
      </div>
    </Show>
  )
}

export function ShopGalleryImage(props: { src: string; alt: string }) {
  const [failed, setFailed] = createSignal(false)

  createEffect(
    on(
      () => props.src,
      () => setFailed(false),
      { defer: true },
    ),
  )

  return (
    <Show when={!failed()} fallback={<ShopPlaceholder class="shop-gallery-img shop-gallery-empty" />}>
      <div class="progressive-cover shop-gallery-img" style={{ 'background-image': cssUrl(props.src) }}>
        <img
          class="shop-gallery-img-inner"
          src={props.src}
          alt={props.alt}
          loading="eager"
          decoding="async"
          onLoad={(e) => e.currentTarget.classList.add('loaded')}
          onError={() => setFailed(true)}
        />
      </div>
    </Show>
  )
}
