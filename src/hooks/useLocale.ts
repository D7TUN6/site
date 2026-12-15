import { createEffect, createMemo, createSignal, type Accessor } from 'solid-js'
import { getLocaleDictionary, getLocaleDictionarySync } from '@/lib/i18n'
import { persistPreferredLanguage } from '@/lib/languagePreference'
import { getUiCopy } from '@/lib/uiText'
import type { Lang, LocaleDictionary } from '@/types/content'

export function useLocale(lang: Accessor<Lang>) {
  const [dict, setDict] = createSignal<LocaleDictionary | null>(getLocaleDictionarySync(lang()))

  createEffect(() => {
    const nextLang = lang()
    const cached = getLocaleDictionarySync(nextLang)
    if (cached) setDict(cached)
    void getLocaleDictionary(nextLang)
      .then(setDict)
      .catch((error) => {
        console.warn('Failed to load locale:', error)
        setDict(cached ?? null)
      })
    try {
      persistPreferredLanguage(nextLang)
    } catch {}
  })

  const copy = createMemo(() => getUiCopy(lang()))
  const mainTitle = createMemo(() => dict()?.site.title || 'D7TUN6.SITE')

  return { dict, setDict, copy, mainTitle }
}
