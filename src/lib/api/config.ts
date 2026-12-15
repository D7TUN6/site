import { apiFetchJson } from '@/lib/api/http'

export type PublicConfig = {
  ok: boolean
  features: Record<string, boolean>
  banners: Record<string, Array<{ id: number; text: string }>>
  websiteArtist: string
  yandexMapsApiKey: string | null
  yandexSearchEnabled: boolean
  yookassa: { shopId: string | null; returnUrl: string | null }
}

type InitialState = { __INITIAL_CONFIG__?: PublicConfig }

/** Server-inlined public config (present on first HTML paint, see server/app.ts). */
export function getInlineConfig(): PublicConfig | null {
  if (typeof window === 'undefined') return null
  const config = (window as unknown as InitialState).__INITIAL_CONFIG__
  return config && config.ok ? config : null
}

export function getPublicConfig(forceFresh = false): Promise<PublicConfig> {
  if (!forceFresh) {
    const inline = getInlineConfig()
    if (inline) return Promise.resolve(inline)
  }
  return apiFetchJson<PublicConfig>('/api/config')
}
