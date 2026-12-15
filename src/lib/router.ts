import { getBlogPostBySlug, getNewsPostBySlug } from '@/lib/blog'
import { getReleaseBySlug } from '@/lib/releaseManifest'
import { getShopProductDetails } from '@/lib/shop'
import type { Lang } from '@/types/content'

export type RouteState = { lang: Lang; route: string }

const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || 'D7TUN6'

const SECTION_TITLES: Record<string, { en: string; ru: string }> = {
  main: { en: '', ru: '' },
  bio: { en: 'Bio', ru: 'Био' },
  music: { en: 'Music', ru: 'Музыка' },
  news: { en: 'News', ru: 'Новости' },
  blog: { en: 'Blog', ru: 'Блог' },
  shop: { en: 'Shop', ru: 'Магазин' },
  links: { en: 'Links', ru: 'Ссылки' },
  legal: { en: 'Legal', ru: 'Инфо' },
  contact: { en: 'Contact', ru: 'Контакты' },
  gallery: { en: 'Gallery', ru: 'Галерея' },
  radio: { en: 'Radio', ru: 'Радио' },
  donate: { en: 'Donate', ru: 'Донат' },
  special: { en: 'Special', ru: 'Особое' },
  projects: { en: 'Projects', ru: 'Проекты' },
  video: { en: 'Video', ru: 'Видео' },
  cart: { en: 'Cart', ru: 'Корзина' },
  account: { en: 'Account', ru: 'Аккаунт' },
  admin: { en: 'Admin', ru: 'Админ' },
  git: { en: 'Git', ru: 'Git' },
}

export function parsePathname(pathname: string): RouteState {
  const parts = pathname.split('/').filter(Boolean)
  const lang: Lang = parts[0] === 'ru' ? 'ru' : 'en'
  if (parts.length === 0) return { lang, route: 'main' }
  // Only `/en` and `/ru` are valid locale prefixes. Anything else (e.g.
  // `/donate`, `/foo/ru`, `/garbage/en`) is not a routed node and must fall
  // through to the 404 view instead of being mistaken for a locale-less page.
  if (parts[0] !== 'en' && parts[0] !== 'ru') {
    return { lang, route: parts.join('/') }
  }
  const route = parts.length <= 1 ? 'main' : parts.slice(1).join('/')
  return { lang, route }
}

export function resolvePageTitle(route: string, lang: Lang): string {
  const section = route.split('/')[0]
  const label = SECTION_TITLES[section]
  if (!label) return `404 - ${SITE_TITLE}`
  const paragraph = label[lang]
  if (!paragraph) return SITE_TITLE
  if (section === 'music' && route.startsWith('music/')) {
    const release = getReleaseBySlug(route.slice('music/'.length))
    if (release) return `${release.albumName} - ${SITE_TITLE}`
  } else if (section === 'shop' && route.startsWith('shop/') && route.replace('shop/', '')) {
    const product = getShopProductDetails(lang, route.slice('shop/'.length))
    if (product) return `${product.title} - ${SITE_TITLE}`
  } else if (section === 'news' && route.startsWith('news/')) {
    const post = getNewsPostBySlug(lang, route.slice('news/'.length))
    if (post) return `${post.title} - ${SITE_TITLE}`
  } else if (section === 'blog' && route.startsWith('blog/')) {
    const post = getBlogPostBySlug(lang, route.slice('blog/'.length))
    if (post) return `${post.title} - ${SITE_TITLE}`
  }
  return `${paragraph} - ${SITE_TITLE}`
}

export function safeDecodeTag(raw: string): string {
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function formatCount(count: number): string {
  return String(Math.max(0, Math.floor(count)))
}

export function buildLanguageHref(target: Lang, route: string): string {
  const suffix = route === 'main' ? '' : `/${route}`
  return `/${target}${suffix}`
}
