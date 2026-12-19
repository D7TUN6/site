import { getBlogPostBySlug, getNewsPostBySlug } from '@/lib/blog'
import { getCollectionManifest, getReleaseBySlug } from '@/lib/releaseManifest'
import { getShopProductDetails } from '@/lib/shop'
import type { Lang } from '@/types/content'

export type RouteState = { lang: Lang; route: string }

const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || 'D7TUN6'

const SECTION_TITLES: Record<string, string> = {
  main: '',
  whoami: 'Whoami',
  video: 'Video',
  gallery: 'Gallery',
  midiverb: 'Midiverb II Web',
  arts: 'My Arts',
  'media-space': 'Media Space',
  'give-money': 'Give Money',
  music: 'Music',
  analogue: 'Analogue',
  exethyl: 'Exethyl',
  news: 'News',
  blog: 'Blog',
  shop: 'Shop',
  legal: 'Legal',
  contact: 'Contact',
  projects: 'Projects',
  cart: 'Cart',
  account: 'Account',
  admin: 'Admin',
  git: 'Git',
}

export function parsePathname(pathname: string): RouteState {
  const parts = pathname.split('/').filter(Boolean)
  const lang: Lang = 'en'
  if (parts.length === 0) return { lang, route: 'whoami' }
  // Only `/en` is a valid locale prefix (legacy `/ru` links render the en
  // page). Anything else (e.g. `/donate`, `/garbage/en`) is not a routed
  // node and must fall through to the 404 view.
  if (parts[0] !== 'en' && parts[0] !== 'ru') {
    return { lang, route: parts.join('/') }
  }
  const rawRoute = parts.length <= 1 ? 'whoami' : parts.slice(1).join('/')
  const route =
    rawRoute === 'bio' || rawRoute === 'home' || rawRoute === ''
      ? 'whoami'
      : rawRoute === 'music' || rawRoute === 'radio' || rawRoute === 'video' || rawRoute === 'gallery'
        ? 'arts'
        : rawRoute === 'shop' || rawRoute === 'donate'
          ? 'give-money'
          : rawRoute === 'news'
            ? 'media-space/news'
            : rawRoute === 'blog'
              ? 'media-space/blog'
              : rawRoute === 'media-space'
                ? 'media-space/news'
                : rawRoute
  return { lang, route }
}

export function resolvePageTitle(route: string, lang: Lang): string {
  const section = route.split('/')[0]
  const label = SECTION_TITLES[section]
  if (!label) return `404 - ${SITE_TITLE}`
  void lang
  const paragraph = label
  if (section === 'music' && route.startsWith('music/')) {
    const release = getReleaseBySlug(route.slice('music/'.length))
    if (release) return `${release.albumName.toLowerCase()} - ${SITE_TITLE}`
  } else if (
    (section === 'analogue' || section === 'exethyl') &&
    route.startsWith(`${section}/`)
  ) {
    const release = getCollectionManifest(section).getBySlug(route.slice(section.length + 1))
    if (release) return `${release.albumName.toLowerCase()} - ${SITE_TITLE}`
  } else if (section === 'shop' && route.startsWith('shop/') && route.replace('shop/', '')) {
    const product = getShopProductDetails(lang, route.slice('shop/'.length))
    if (product) return `${product.title.toLowerCase()} - ${SITE_TITLE}`
  } else if (section === 'news' && route.startsWith('news/')) {
    const post = getNewsPostBySlug(lang, route.slice('news/'.length))
    if (post) return `${post.title.toLowerCase()} - ${SITE_TITLE}`
  } else if (section === 'blog' && route.startsWith('blog/')) {
    const post = getBlogPostBySlug(lang, route.slice('blog/'.length))
    if (post) return `${post.title.toLowerCase()} - ${SITE_TITLE}`
  }
  return `${paragraph.toLowerCase()} - ${SITE_TITLE}`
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
