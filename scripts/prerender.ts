import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SRC_LOCALES = path.join(ROOT, 'src', 'locales')
const DIST = path.join(ROOT, 'dist')
const OUT = path.join(DIST, 'prerendered')

// ── locale dict extraction (mirrors src/lib/i18n.ts parseLocale) ──────────
const audioKeys = [
  'heading',
  'quality',
  'equalizer',
  'effects',
  'bitcrusher',
  'delay',
  'reverb',
  'chorus',
  'comb',
  'tape',
  'preset',
  'bitDepth',
  'reduction',
  'mix',
  'feedback',
  'time',
  'enabled',
  'tabQuality',
  'tabEq',
  'tabEffects',
  'headphoneComp',
  'searchHeadphones',
  'resetAutoEq',
  'autoEqLabel',
  'killSwitch',
  'panic',
  'tapeEmulation',
  'saturation',
  'bias',
  'noise',
  'wow',
  'flutter',
  'deckMechanism',
  'wear',
  'chewTape',
  'dolbyC',
  'wetDry',
  'lofiFx',
  'combFilter',
  'delayMs',
  'resonance',
  'rate',
  'depth',
  'dubDelay',
  'close',
] as const
const adminKeys = [
  'articles',
  'gallery',
  'releases',
  'videos',
  'shop',
  'submissions',
  'pages',
  'create',
  'edit',
  'delete',
  'save',
  'cancel',
  'title',
  'content',
  'date',
  'slug',
  'excerpt',
  'search',
  'category',
  'artist',
  'tags',
] as const

function decodeEnt(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

function firstSection(source: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(source)
  return m?.[1] ?? null
}

function childText(section: string, key: string): string | null {
  const m = new RegExp(`<${key}>([\\s\\S]*?)</${key}>`).exec(section)
  if (!m) return null
  let stripped = m[1]
  let prevStrip = ''
  while (prevStrip !== stripped) {
    prevStrip = stripped
    stripped = stripped.replace(/<[^>]*>/g, '')
  }
  return decodeEnt(stripped).trim()
}

function parseLocale(source: string): { locale: Record<string, unknown>; ok: boolean } {
  if (/<parsererror/.test(source)) return { locale: {}, ok: false }
  const localeXml = firstSection(source, 'locale')
  if (!localeXml) return { locale: {}, ok: false }
  const a = (sel: string) => {
    const [section, key] = sel.split(' > ')
    const sec = firstSection(localeXml, section)
    return sec ? (childText(sec, key) ?? '') : ''
  }
  const audio = {} as Record<string, string>
  for (const k of audioKeys) {
    const v = a(`audio > ${k}`)
    if (v) audio[k] = v
  }
  const admin = {} as Record<string, string>
  for (const k of adminKeys) {
    const v = a(`admin > ${k}`)
    if (v) admin[k] = v
  }
  const result = {
    site: { title: a('site > title') },
    nav: {
      main: a('nav > main'),
      bio: a('nav > bio'),
      music: a('nav > music'),
      news: a('nav > news'),
      blog: a('nav > blog'),
      links: a('nav > links'),
      donate: a('nav > donate'),
      shop: a('nav > shop'),
      special: a('nav > special'),
      projects: a('nav > projects'),
      gallery: a('nav > gallery'),
      video: a('nav > video'),
      radio: a('nav > radio'),
    },
    loader: {
      detecting: a('loader > detecting'),
      fallback: a('loader > fallback'),
      english: a('loader > english'),
      russian: a('loader > russian'),
    },
    ...(audio.heading ? { audio } : {}),
    ...(admin.articles ? { admin } : {}),
  }
  const ok = Boolean(
    result.site.title &&
    result.nav.main &&
    result.nav.bio &&
    result.nav.music &&
    result.nav.news &&
    result.nav.blog &&
    result.nav.links &&
    result.nav.donate &&
    result.nav.shop &&
    result.nav.projects &&
    result.nav.gallery &&
    result.nav.video &&
    result.nav.radio &&
    result.loader.detecting &&
    result.loader.fallback &&
    result.loader.english &&
    result.loader.russian,
  )
  return { locale: result, ok }
}

async function buildDicts(): Promise<Record<string, Record<string, unknown>>> {
  const dicts: Record<string, Record<string, unknown>> = {}
  for (const lang of ['en', 'ru'] as const) {
    const xml = await readFile(path.join(SRC_LOCALES, `${lang}.xml`), 'utf-8')
    const { locale, ok } = parseLocale(xml)
    if (!ok) throw new Error(`prerender: failed to parse locale dict ${lang}`)
    dicts[lang] = locale
  }
  return dicts
}

// ── route plan ──────────────────────────────────────────────────────────────
// 'main'→''; the rest map to /:lang/:route. links/special are pure-copy pages;
// music/news index render synchronously from the bundled release/news-manifest
// snapshots (no API), so SSR output matches the hydrated DOM 1:1. Data-driven
// detail pages (music/:slug, news/:slug, blog/*, gallery, video, shop, radio)
// are left to the SPA boot — prerendering a loading shell would only add a
// hydration layout shift.
const STATIC_ROUTES = [
  'main',
  'bio',
  'legal',
  'contact',
  'git',
  'donate',
  'projects',
  'links',
  'special',
  'music',
  'news',
] as const

function buildPlan(): Array<{ pathname: string; id: string }> {
  const plan: Array<{ pathname: string; id: string }> = []
  const push = (pathname: string, id: string) => plan.push({ pathname, id })
  push('/', 'en-main')
  push('/index.html', 'en-main')
  for (const lang of ['en', 'ru'] as const) {
    for (const route of STATIC_ROUTES) {
      push(`/${lang}${route === 'main' ? '' : `/${route}`}`, `${lang}-${route}`)
      push(`/${lang}/${route}`, `${lang}-${route}`)
    }
  }
  return plan
}

const seen = new Set<string>()
const plan = buildPlan().filter((p) => (seen.has(p.pathname) ? false : (seen.add(p.pathname), true)))

// Per-route lazy-page modules (see src/App.tsx): prerendered routes other than
// main/bio/legal/contact/git/donate are code-split, so each route's html must
// modulepreload its chunk or hydration would run before the module is in
// memory and swap the SSR markup for an empty flash. Music/news/projects are
// shared chunks exposed as `_name-hash.js` keys in the manifest, while
// links/special resolve to their module key — so match by src path or name.
const ROUTE_CHUNKS: Record<string, { module: string; name: string }> = {
  projects: { module: 'src/components/projects-index.tsx', name: 'projects-index' },
  special: { module: 'src/components/pages/special.tsx', name: 'special' },
  news: { module: 'src/components/pages/news.tsx', name: 'news' },
  links: { module: 'src/components/pages/links.tsx', name: 'links' },
}

type ManifestEntry = { file?: string; name?: string; src?: string; imports?: string[] }

function resolveManifestChunk(
  manifest: Record<string, ManifestEntry>,
  target: { module: string; name: string },
): ManifestEntry | undefined {
  const direct = manifest[target.module]
  if (direct?.file) return direct
  for (const [id, entry] of Object.entries(manifest)) {
    if (entry.src === target.module && entry.file) return entry
  }
  for (const [id, entry] of Object.entries(manifest)) {
    if ((id.includes(target.name) || entry.name === target.name) && entry.file) return entry
  }
  return undefined
}

function collectChunkFiles(
  manifest: Record<string, ManifestEntry>,
  target: { module: string; name: string },
): string[] {
  const out: string[] = []
  const seenIds = new Set<string>()
  const root = resolveManifestChunk(manifest, target)
  const walk = (id: string, isRoot: boolean) => {
    if (seenIds.has(id)) return
    seenIds.add(id)
    if (id === 'index.html') return
    const entry = manifest[id]
    if (!entry) return
    if (entry.file && !isRoot) out.push(entry.file)
    for (const dep of entry.imports ?? []) walk(dep, false)
  }
  if (root?.file) {
    // root chunk itself, plus everything it depends on
    out.push(root.file)
    for (const dep of root.imports ?? []) walk(dep, false)
  }
  return out
}

async function readManifest(): Promise<Record<string, ManifestEntry>> {
  const manifestPath = path.join(DIST, '.vite', 'manifest.json')
  try {
    return JSON.parse(await readFile(manifestPath, 'utf-8')) as Record<string, ManifestEntry>
  } catch {
    return {}
  }
}

// preload config: features enabled by default (server injects the real one at
// runtime via __INITIAL_CONFIG__ before hydration overrides markup)
const PRECONFIG = {
  ok: true,
  features: {},
  banners: {},
  websiteArtist: 'D7TUN6',
  yandexMapsApiKey: null,
  yandexSearchEnabled: false,
  yookassa: { shopId: null, returnUrl: null },
}

/**
 * Image preload for the LCP hero. bg.avif is a CSS background-image discovered
 * only after the (large, inline) stylesheet parses; on throttled mobile that's
 * the gap between FCP and LCP. Version comes from the route's own prerendered
 * CSS so it can never drift from what the stylesheet actually references.
 */
function heroImagePreload(template: string): string {
  const raw = /url\(\s*(?:"|')?(\/media\/background\/bg\.avif[^"')]*)/i.exec(template)?.[1] ?? ''
  if (!raw) return ''
  return `  <link rel="preload" as="image" href="${raw}" fetchpriority="high" />\n`
}

async function main() {
  const dicts = await buildDicts()
  const template = await readFile(path.join(DIST, 'index.html'), 'utf-8')
  const cssHref = /<link\s+rel="stylesheet"[^>]*href="([^"]*\.css)"/i.exec(template)?.[1] ?? ''
  const cssText = cssHref ? await readFile(path.join(DIST, cssHref.replace(/^\//, '')), 'utf-8').catch(() => '') : ''
  const { renderRoute, getHydrationScript } = await import(path.join(DIST, 'ssr', 'prerender-entry.js'))
  const hydrationScript = getHydrationScript()
  const manifest = await readManifest()

  await mkdir(OUT, { recursive: true })
  const documentPlan: Record<string, string> = {}

  for (const { pathname, id } of plan) {
    const html = await renderRoute(pathname, {
      dict: dicts,
      config: PRECONFIG,
    })
    const route = id.slice(3) // strip 'en-' / 'ru-'
    const chunkTarget = ROUTE_CHUNKS[route]
    const preloads = chunkTarget
      ? collectChunkFiles(manifest, chunkTarget)
          .map((f) => `  <link rel="modulepreload" href="/assets/${f.replace(/^assets\//, '')}" />`)
          .join('\n')
      : ''
    const preloadBlock = preloads ? `${preloads}\n` : ''
    const heroPreload = heroImagePreload(cssText || template)
    // Critical-CSS: the prerendered head must NOT carry the render-blocking
    // external 165KB stylesheet (it is ~149KB of rules this route never uses —
    // the exact thing the LH unused-css audit flags, and the single biggest
    // FCP/LCP cost on mobile here). Instead inline only the subset that
    // matches this route's own prerendered DOM (plus the safelist in
    // scripts/critical-css.ts: state pseudos, js-state classes, keyframes,
    // font-face, @media/@supports). The full stylesheet stays on disk as an
    // immutable, cacheable /assets file loaded by hydration for later JS/SSR
    // interactions, so nothing visually regresses after first paint.
    // The pre-rendered head keeps the FULL external (immutable, cacheable)
    // stylesheet. Inlining a subset and stripping the <link> drops
    // :focus/:focus-visible frames, js-state and module styles, hover and
    // shared rules, and mis-sizes the nav.
    const document = template
      .replace('</head>', `${heroPreload}${preloadBlock}  ${hydrationScript}\n  </head>`)
      .replace('<div id="root"></div>', `<div id="root">${html}</div>`)
    await writeFile(path.join(OUT, `${id}.html`), document)
    documentPlan[pathname] = `${id}.html`
  }

  await writeFile(path.join(DIST, 'prerendered-manifest.json'), JSON.stringify(documentPlan, null, 2))
  console.info(`prerender: ${plan.length} routes written to dist/prerendered`)
  process.exit(0)
}

main().catch((err) => {
  console.error('prerender failed:', err)
  process.exit(1)
})
