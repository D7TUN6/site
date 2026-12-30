import { buildPageMeta, projectSlugFromPath, type PageMeta } from '../../shared/page-meta'
import type { ServerProject } from '../../shared/project-model'
import { findProject } from './project-pages'

const FALLBACK_ORIGIN = 'https://d7tun6.neome.uk'

function currentOrigin(): string {
  if (typeof window !== 'undefined' && window.location && typeof window.location.origin === 'string' && window.location.origin) {
    return window.location.origin
  }
  return FALLBACK_ORIGIN
}

function currentPath(route: string): string {
  if (typeof window !== 'undefined' && window.location && typeof window.location.pathname === 'string' && window.location.pathname) {
    return window.location.pathname
  }
  return route === 'whois' || !route ? '/' : `/${route}`
}

export function metaForRoute(route: string): PageMeta {
  const pathname = currentPath(route)
  const slug = projectSlugFromPath(pathname) ?? (route.startsWith('arts/projects/') ? route.slice('arts/projects/'.length) : null)
  const project = slug ? findProject(slug) : null
  return buildPageMeta({ pathname, origin: currentOrigin(), project })
}

function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  const head = document.head
  if (!head) return
  let el = head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    head.appendChild(el)
  }
  el.setAttribute('content', content)
}

export function applyPageMeta(meta: PageMeta) {
  if (typeof document === 'undefined') return
  document.title = meta.title
  if (!document.head) return
  setMetaTag('name', 'description', meta.description)
  setMetaTag('property', 'og:site_name', meta.siteName)
  setMetaTag('property', 'og:title', meta.title)
  setMetaTag('property', 'og:description', meta.description)
  setMetaTag('property', 'og:type', meta.type)
  setMetaTag('property', 'og:url', meta.url)
  setMetaTag('property', 'og:image', meta.image)
  setMetaTag('property', 'og:image:alt', meta.imageAlt)
  setMetaTag('name', 'twitter:card', 'summary_large_image')
  setMetaTag('name', 'twitter:title', meta.title)
  setMetaTag('name', 'twitter:description', meta.description)
  setMetaTag('name', 'twitter:image', meta.image)
  let canonical = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null
  if (!canonical) {
    canonical = document.createElement('link')
    canonical.setAttribute('rel', 'canonical')
    document.head.appendChild(canonical)
  }
  canonical.setAttribute('href', meta.url)
}

export function syncRouteMeta(route: string) {
  applyPageMeta(metaForRoute(route))
}

export function applyProjectMeta(project: ServerProject) {
  applyPageMeta(
    buildPageMeta({
      pathname: `/arts/projects/${project.slug}`,
      origin: currentOrigin(),
      project,
    }),
  )
}
