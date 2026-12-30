export const SITE_TITLE = 'D7TUN6'
export const SITE_DESCRIPTION = 'D7TUN6: degenerate sounds from the underground'
export const RADIO_DESCRIPTION = 'D7TUN6 FM degenerate radio'
export const DEFAULT_PREVIEW_IMAGE = '/media/image/og/d7tun6.webp'
export const RADIO_PREVIEW_IMAGE = '/media/image/og/d7tun6-radio.webp'

export type MetaProject = {
  slug: string
  title: string
  description: string
  image: string
}

export type PageMeta = {
  title: string
  description: string
  url: string
  image: string
  imageAlt: string
  type: string
  siteName: string
}

const SECTION_TITLES: Record<string, string> = {
  whois: '',
  midiverb: 'midiverb ii web',
  arts: 'my stuff',
  'media-space': 'media space',
  'give-money': 'give money',
  legal: 'legal',
  contact: 'contact',
  git: 'git',
  cart: 'cart',
  account: 'account',
  admin: 'admin',
}

const SUB_TITLES: Record<string, string> = {
  music: 'music',
  projects: 'projects',
  radio: 'radio',
  video: 'video',
  gallery: 'gallery',
  news: 'news',
  blog: 'blog',
  merch: 'merch',
  donate: 'donate',
}

export function normalizeMetaPath(pathname: string): string {
  let raw = (pathname || '/').split(/[?#]/)[0]
  try {
    raw = decodeURIComponent(raw)
  } catch {}
  const parts = raw.split('/').filter(Boolean)
  while (parts[0] === 'en' || parts[0] === 'ru') parts.shift()
  let path = `/${parts.join('/')}`
  if (path === '/index.html' || path === '/') return '/'
  if (path === '/home' || path === '/bio' || path === '/whoami' || path === '/main') path = '/whois'
  if (path === '/projects') path = '/arts/projects'
  else if (path.startsWith('/projects/')) path = `/arts/projects/${path.slice('/projects/'.length)}`
  else if (path === '/radio') path = '/arts/radio'
  else if (path === '/music') path = '/arts/music'
  else if (path.startsWith('/music/')) path = `/arts/music/${path.slice('/music/'.length)}`
  else if (path === '/video') path = '/arts/video'
  else if (path.startsWith('/video/')) path = `/arts/video/${path.slice('/video/'.length)}`
  else if (path === '/gallery') path = '/arts/gallery'
  else if (path.startsWith('/gallery/')) path = `/arts/gallery/${path.slice('/gallery/'.length)}`
  else if (path === '/news') path = '/media-space/news'
  else if (path.startsWith('/news/')) path = `/media-space/news/${path.slice('/news/'.length)}`
  else if (path === '/blog') path = '/media-space/blog'
  else if (path.startsWith('/blog/')) path = `/media-space/blog/${path.slice('/blog/'.length)}`
  else if (path === '/shop') path = '/give-money/merch'
  else if (path.startsWith('/shop/')) path = `/give-money/merch/${path.slice('/shop/'.length)}`
  else if (path === '/donate') path = '/give-money/donate'
  return path
}

export function projectSlugFromPath(pathname: string): string | null {
  const match = /^\/arts\/projects\/([a-z0-9][a-z0-9._-]*)$/i.exec(normalizeMetaPath(pathname))
  return match?.[1] ?? null
}

function absoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  const cleaned = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
  return `${origin}${cleaned}`
}

function sectionTitle(path: string): string {
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return SITE_TITLE
  if (parts[0] === 'arts') {
    const sub = parts[1] ? SUB_TITLES[parts[1]] : undefined
    return sub ? `${sub} - ${SITE_TITLE}` : SITE_TITLE
  }
  if (parts[0] === 'media-space') {
    const sub = parts[1] ? SUB_TITLES[parts[1]] : undefined
    return sub ? `${sub} - ${SITE_TITLE}` : SITE_TITLE
  }
  if (parts[0] === 'give-money') {
    const sub = parts[1] ? SUB_TITLES[parts[1]] : undefined
    return sub ? `${sub} - ${SITE_TITLE}` : SITE_TITLE
  }
  const label = SECTION_TITLES[parts[0]] ?? parts[0]
  return label ? `${label} - ${SITE_TITLE}` : SITE_TITLE
}

export function buildPageMeta(input: {
  pathname: string
  origin: string
  project?: MetaProject | null
}): PageMeta {
  const origin = input.origin.replace(/\/+$/, '')
  const path = normalizeMetaPath(input.pathname)
  if (path === '/arts/radio') {
    return {
      title: 'D7TUN6 FM',
      description: RADIO_DESCRIPTION,
      url: `${origin}${path}`,
      image: absoluteUrl(origin, RADIO_PREVIEW_IMAGE),
      imageAlt: RADIO_DESCRIPTION,
      type: 'website',
      siteName: SITE_TITLE,
    }
  }
  if (path.startsWith('/arts/projects/') && input.project) {
    const project = input.project
    return {
      title: project.title || SITE_TITLE,
      description: project.description || SITE_DESCRIPTION,
      url: `${origin}/arts/projects/${project.slug}`,
      image: absoluteUrl(origin, project.image || DEFAULT_PREVIEW_IMAGE),
      imageAlt: project.title || SITE_TITLE,
      type: 'website',
      siteName: SITE_TITLE,
    }
  }
  return {
    title: sectionTitle(path),
    description: SITE_DESCRIPTION,
    url: `${origin}${path}`,
    image: absoluteUrl(origin, DEFAULT_PREVIEW_IMAGE),
    imageAlt: SITE_DESCRIPTION,
    type: 'website',
    siteName: SITE_TITLE,
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function setMetaTag(html: string, attr: 'name' | 'property', key: string, content: string): string {
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`
  const re = new RegExp(`<meta\\b[^>]*\\b${attr}=["']${escapeRegExp(key)}["'][^>]*>`, 'i')
  if (re.test(html)) return html.replace(re, tag)
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`)
}

function setCanonical(html: string, href: string): string {
  const tag = `<link rel="canonical" href="${escapeHtml(href)}" />`
  const re = /<link\b[^>]*\brel=["']canonical["'][^>]*>/i
  if (re.test(html)) return html.replace(re, tag)
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`)
}

function setTitle(html: string, title: string): string {
  const tag = `<title>${escapeHtml(title)}</title>`
  if (/<title>[\s\S]*?<\/title>/i.test(html)) return html.replace(/<title>[\s\S]*?<\/title>/i, tag)
  return html.replace(/<\/head>/i, `  ${tag}\n</head>`)
}

export function injectMetaIntoHtml(html: string, meta: PageMeta): string {
  let out = setTitle(html, meta.title)
  out = setMetaTag(out, 'name', 'description', meta.description)
  out = setMetaTag(out, 'property', 'og:site_name', meta.siteName)
  out = setMetaTag(out, 'property', 'og:title', meta.title)
  out = setMetaTag(out, 'property', 'og:description', meta.description)
  out = setMetaTag(out, 'property', 'og:type', meta.type)
  out = setMetaTag(out, 'property', 'og:url', meta.url)
  out = setMetaTag(out, 'property', 'og:image', meta.image)
  out = setMetaTag(out, 'property', 'og:image:alt', meta.imageAlt)
  out = setMetaTag(out, 'name', 'twitter:card', 'summary_large_image')
  out = setMetaTag(out, 'name', 'twitter:title', meta.title)
  out = setMetaTag(out, 'name', 'twitter:description', meta.description)
  out = setMetaTag(out, 'name', 'twitter:image', meta.image)
  out = setCanonical(out, meta.url)
  return out
}
