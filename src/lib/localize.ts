import { getLocaleDictionarySync } from '@/lib/i18n'
import type { Lang } from '@/types/content'

/** Pick a localized string without touching the XML dictionary. */
export function localized(lang: Lang | string, en: string, ru: string): string {
  return lang === 'ru' ? ru : en
}

/** Prefer the admin dictionary entry, then fall back to the inline translation. */
export function localizedAdmin(lang: Lang | string, key: string, en: string, ru: string): string {
  const dictionary = getLocaleDictionarySync(lang as Lang)?.admin as Record<string, string> | undefined
  return dictionary?.[key] || localized(lang, en, ru)
}
