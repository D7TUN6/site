import { getBlogPostBySlug, getNewsPostBySlug } from '@/lib/blog'
import { getCollectionManifest, getReleaseBySlug } from '@/lib/releaseManifest'
import { getShopProductDetails } from '@/lib/shop'
import type { Lang } from '@/types/content'

type RouteState = { lang: Lang; route: string; canonicalPath: string }

const SITE_TITLE = import.meta.env.VITE_SITE_TITLE || 'D7TUN6'

const SECTION_TITLES: Record<string, string> = {
  main: '',
  whois: 'Whois',
  video: 'Video',
  gallery: 'Gallery',
  midiverb: 'Midiverb II Web',
  arts: 'My Stuff',
  'media-space': 'Media Space',
  'give-money': 'Give Money',
  unreleases: 'Unreleases',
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

function resolveRoute(pathOnly: string): { route: string; canonicalPath: string } {
  const parts = pathOnly.split('/').filter(Boolean)
  // There is no second locale anymore. Strip legacy `/en` (and old `/ru`)
  // prefixes so bookmarked links keep resolving to the canonical URL.
  while (parts[0] === 'en' || parts[0] === 'ru') parts.shift()
  const raw = parts.join('/')

  const routeTo = (route: string, canonicalPath = `/${route}`) => ({ route, canonicalPath })

  if (!raw || raw === 'index.html') return { route: 'whois', canonicalPath: '/' }
  if (raw === 'whois' || raw === 'home' || raw === 'bio' || raw === 'whoami' || raw === 'main') {
    return routeTo('whois')
  }

  // Legacy top-level pages now live inside the tabbed sections.
  if (raw === 'arts') return routeTo('arts/music')
  if (raw === 'music') return routeTo('arts/music')
  if (raw.startsWith('music/')) return routeTo(`arts/music/${raw.slice('music/'.length)}`)

  if (raw === 'projects') return routeTo('arts/projects')
  if (raw.startsWith('projects/')) return routeTo(`arts/projects/${raw.slice('projects/'.length)}`)

  if (raw === 'radio') return routeTo('arts/radio')
  if (raw === 'video') return routeTo('arts/video')
  if (raw.startsWith('video/')) return routeTo(`arts/video/${raw.slice('video/'.length)}`)
  if (raw === 'gallery') return routeTo('arts/gallery')
  if (raw.startsWith('gallery/')) return routeTo(`arts/gallery/${raw.slice('gallery/'.length)}`)

  if (raw === 'media-space') return routeTo('media-space/news')
  if (raw === 'news') return routeTo('media-space/news')
  if (raw.startsWith('news/')) return routeTo(`media-space/news/${raw.slice('news/'.length)}`)
  if (raw === 'blog') return routeTo('media-space/blog')
  if (raw.startsWith('blog/')) return routeTo(`media-space/blog/${raw.slice('blog/'.length)}`)

  if (raw === 'give-money') return routeTo('give-money/merch')
  if (raw === 'give-money/nothing') return routeTo('give-money/donate')
  if (raw === 'shop') return routeTo('give-money/merch')
  if (raw.startsWith('shop/')) return routeTo(`give-money/merch/${raw.slice('shop/'.length)}`)
  if (raw === 'donate') return routeTo('give-money/donate')

  return routeTo(raw)
}

export function canonicalRoutePath(href: string): string {
  const match = /^([^?#]*)([?#].*)?$/.exec(href)
  const pathOnly = match?.[1] || '/'
  const suffix = match?.[2] || ''
  const { canonicalPath } = resolveRoute(pathOnly)
  return `${canonicalPath}${suffix}`
}

export function parsePathname(pathname: string): RouteState {
  const { route, canonicalPath } = resolveRoute(pathname)
  return { lang: 'en', route, canonicalPath }
}

export function resolvePageTitle(route: string, lang: Lang): string {
  const section = route.split('/')[0]
  const tab = route.split('/')[1]
  const label =
    section === 'arts' && tab && SECTION_TITLES[tab] ? SECTION_TITLES[tab] : SECTION_TITLES[section]
  if (!label) return `404 - ${SITE_TITLE}`
  void lang
  if (route.startsWith('arts/music/') && !route.startsWith('arts/music/tag/')) {
    const release = getReleaseBySlug(route.slice('arts/music/'.length))
    if (release) return `${release.albumName.toLowerCase()} - ${SITE_TITLE}`
  } else if (
    (section === 'analogue' || section === 'exethyl' || section === 'unreleases') &&
    route.startsWith(`${section}/`)
  ) {
    const release = getCollectionManifest(section).getBySlug(route.slice(section.length + 1))
    if (release) return `${release.albumName.toLowerCase()} - ${SITE_TITLE}`
  } else if (route.startsWith('give-money/merch/')) {
    const product = getShopProductDetails(lang, route.slice('give-money/merch/'.length))
    if (product) return `${product.title.toLowerCase()} - ${SITE_TITLE}`
  } else if (route.startsWith('media-space/news/')) {
    const post = getNewsPostBySlug(lang, route.slice('media-space/news/'.length))
    if (post) return `${post.title.toLowerCase()} - ${SITE_TITLE}`
  } else if (route.startsWith('media-space/blog/')) {
    const post = getBlogPostBySlug(lang, route.slice('media-space/blog/'.length))
    if (post) return `${post.title.toLowerCase()} - ${SITE_TITLE}`
  }
  return `${label.toLowerCase()} - ${SITE_TITLE}`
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
