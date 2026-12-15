import { createEffect, createMemo, createSignal } from 'solid-js'
import type { CartItem } from '@/types/shop'

const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || 'D7TUN6'
export const CART_STORAGE_KEY = `${SITE_TITLE}.cart.v1`

function loadCart(): CartItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map((item) => {
        const candidate = item as Partial<CartItem>
        return {
          slug: typeof candidate.slug === 'string' ? candidate.slug : '',
          quantity: Number.isFinite(candidate.quantity) ? Math.floor(Number(candidate.quantity)) : 0,
        }
      })
      .filter((item) => item.slug && item.quantity > 0)
  } catch {
    return []
  }
}

export function useCart() {
  const [cart, setCart] = createSignal<CartItem[]>(loadCart())

  createEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart()))
    } catch {}
  })

  function incrementCart(slug: string, delta = 1) {
    setCart((current) => {
      const item = current.find((entry) => entry.slug === slug)
      const quantity = (item?.quantity ?? 0) + delta
      const normalized = Number.isFinite(quantity) ? Math.floor(quantity) : 0
      const next = current.filter((entry) => entry.slug !== slug)
      if (normalized > 0) next.push({ slug, quantity: normalized })
      return next
    })
  }

  const cartTotalItems = createMemo(() => cart().reduce((sum, item) => sum + item.quantity, 0))

  return { cart, setCart, incrementCart, cartTotalItems }
}
