import { createEffect, createSignal } from 'solid-js'
import { applySiteSettings, loadSiteSettings, saveSiteSettings, type SiteSettings } from '@/lib/site-settings'

export function useSiteSettings() {
  const [settings, setSettings] = createSignal<SiteSettings>(loadSiteSettings())
  const [settingsOpen, setSettingsOpen] = createSignal(false)

  createEffect(() => {
    applySiteSettings(settings())
    saveSiteSettings(settings())
  })

  function patchSettings(patch: Partial<SiteSettings>) {
    setSettings((current) => ({ ...current, ...patch }))
  }

  return { settings, setSettings, settingsOpen, setSettingsOpen, patchSettings }
}
