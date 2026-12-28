import type { Lang } from '@/types/content'

import enShop from '../../content/mdx/en/base/shop.mdx?raw'
import enLegal from '../../content/mdx/en/base/legal.mdx?raw'
import enContact from '../../content/mdx/en/base/contact.mdx?raw'
import enGit from '../../content/mdx/en/base/git.mdx?raw'

function cleanup(source: string): string {
  return source
    .replace(/^---[\s\S]*?---\n?/m, '')
    .replace(/^import\s+.+$/gm, '')
    .trim()
}

const pages: Record<Lang, Record<string, string>> = {
  en: {
    shop: cleanup(enShop),
    legal: cleanup(enLegal),
    contact: cleanup(enContact),
    git: cleanup(enGit),
  },
}

export function getPageMarkdown(lang: Lang, route: string): string {
  return pages[lang]?.[route] || ''
}
