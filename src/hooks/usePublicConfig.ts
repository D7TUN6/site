import { createEffect, createSignal } from 'solid-js'
import { getInlineConfig, getPublicConfig, type PublicConfig } from '@/lib/api/config'

export function usePublicConfig() {
  const [publicConfig, setPublicConfig] = createSignal<PublicConfig | null>(getInlineConfig())

  async function refreshPublicConfig() {
    const inline = getInlineConfig()
    if (inline) setPublicConfig(inline)
    try {
      setPublicConfig(await getPublicConfig(true))
    } catch {
      if (!getInlineConfig()) setPublicConfig(null)
    }
  }

  createEffect(() => {
    void refreshPublicConfig()
  })

  return { publicConfig, setPublicConfig, refreshPublicConfig }
}
