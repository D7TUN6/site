import { createSignal } from 'solid-js'
import staticManifest from '@/generated/shop-manifest.json'
import type { Lang } from '@/types/content'
import type { ShopProduct, ShopProductDetails } from '@/types/shop'

type ManifestProduct = ShopProduct & {
  unitAmount?: number
  descriptionMarkdown?: string
  description?: { en?: string; ru?: string }
}

type ShopManifest = { products: ManifestProduct[] }

const [manifest, setManifest] = createSignal<ShopManifest>(staticManifest as ShopManifest)
const productBySlug = () => new Map<string, ManifestProduct>(manifest().products.map((p) => [p.slug, p]))

// The build-time manifest is only a seed: production regenerates it from the
// media tree, so the client refreshes it at runtime.
export async function refreshShopManifest(): Promise<void> {
  try {
    const response = await fetch('/api/shop/manifest', { cache: 'no-store' })
    if (!response.ok) return
    const body = (await response.json()) as ShopManifest
    if (Array.isArray(body.products)) setManifest(body)
  } catch {
    /* keep the current manifest */
  }
}

export function getAllShopProducts(): ShopProduct[] {
  return manifest().products
}

export function getShopProductDetails(lang: Lang, slug: string): ShopProductDetails | null {
  const product = productBySlug().get(slug)
  if (!product) return null
  const descriptionMarkdown = product.description?.en || product.descriptionMarkdown || ''
  return { ...product, lang, descriptionMarkdown }
}
