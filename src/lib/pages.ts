import type { Lang } from '@/types/content'

import enMain from '../../content/mdx/en/base/main.mdx?raw'
import enLinks from '../../content/mdx/en/base/links.mdx?raw'
import enDonate from '../../content/mdx/en/base/donate.mdx?raw'
import enNews from '../../content/mdx/en/base/news.mdx?raw'
import enBlog from '../../content/mdx/en/base/blog.mdx?raw'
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
    main: cleanup(enMain),
    links: cleanup(enLinks),
    donate: cleanup(enDonate),
    news: cleanup(enNews),
    blog: cleanup(enBlog),
    shop: cleanup(enShop),
    legal: cleanup(enLegal),
    contact: cleanup(enContact),
    git: cleanup(enGit),
  },
}

export function getPageMarkdown(lang: Lang, route: string): string {
  return pages[lang]?.[route] || ''
}
