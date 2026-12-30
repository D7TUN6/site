import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const ROOT = process.cwd()
const MANIFEST_DIR = path.join(ROOT, 'src', 'generated')
const CONTENT_DIR = path.join(ROOT, 'content', 'mdx')
const OUT_PATH = path.join(ROOT, 'public', 'sitemap.xml')

const ORIGIN = (process.env.APP_ORIGIN || 'https://d7tun6.neome.uk').replace(/\/+$/, '')

interface SitemapUrl {
  loc: string
  lastmod?: string
  priority: number
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function parseFrontmatter(source: string): Record<string, string> {
  const normalized = source.replace(/^\uFEFF/, '')
  if (!normalized.startsWith('---\n')) return {}
  const endIndex = normalized.indexOf('\n---\n', 4)
  if (endIndex === -1) return {}
  const raw = normalized.slice(4, endIndex)
  const data: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const i = line.indexOf(':')
    if (i === -1) continue
    const key = line.slice(0, i).trim()
    const value = line
      .slice(i + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
    if (key) data[key] = value
  }
  return data
}

function urlEntry(u: SitemapUrl): string {
  const lines = [`  <url>\n    <loc>${escapeXml(u.loc)}</loc>`]
  if (u.lastmod) lines.push(`    <lastmod>${u.lastmod}</lastmod>`)
  lines.push(`    <priority>${u.priority}</priority>`)
  lines.push('  </url>')
  return lines.join('\n')
}

async function readReleaseSlugs(manifestName: string): Promise<Array<{ slug: string; lastmod?: string }>> {
  try {
    const manifest = JSON.parse(await readFile(path.join(MANIFEST_DIR, manifestName), 'utf-8'))
    return (manifest.releases ?? [])
      .filter((release: { slug?: unknown }) => typeof release.slug === 'string' && release.slug)
      .map((release: { slug: string; releaseDate?: string }) => {
        const date = release.releaseDate || ''
        const iso = date.match(/^(\d{4})-(\d{2})-(\d{2})$/)
        const dmy = date.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
        return {
          slug: release.slug,
          lastmod: iso ? date : dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : undefined,
        }
      })
  } catch (e) {
    console.error(`Failed to read ${manifestName}:`, e)
    return []
  }
}

async function readContentSlugs(type: 'news' | 'blog'): Promise<string[]> {
  const slugs = new Set<string>()
  const dir = path.join(CONTENT_DIR, 'en', type)
  try {
    const files = await readdir(dir)
    for (const file of files) {
      if (!file.endsWith('.mdx')) continue
      const source = await readFile(path.join(dir, file), 'utf-8')
      const fm = parseFrontmatter(source)
      slugs.add(fm.slug?.trim() || file.replace(/\.mdx$/, ''))
    }
  } catch {}
  return [...slugs].sort()
}

async function readProjectSlugs(): Promise<string[]> {
  const slugs = new Set<string>()
  const dir = path.join(ROOT, 'content', 'projects')
  try {
    const files = await readdir(dir)
    for (const file of files) {
      if (!file.endsWith('.mdx')) continue
      const source = await readFile(path.join(dir, file), 'utf-8')
      const fm = parseFrontmatter(source)
      const slug = fm.slug?.trim() || file.replace(/\.mdx$/, '')
      if (/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) slugs.add(slug)
    }
  } catch {}
  return [...slugs].sort()
}

async function main() {
  const urls: SitemapUrl[] = []
  const push = (route: string, priority: number, lastmod?: string) => {
    const suffix = route ? `/${route.replace(/^\/+/, '')}` : ''
    urls.push({ loc: `${ORIGIN}${suffix}`, priority, lastmod })
  }

  const staticPages: Array<{ route: string; priority: number }> = [
    { route: '', priority: 1.0 },
    { route: 'whois', priority: 0.9 },
    { route: 'arts/music', priority: 0.9 },
    { route: 'arts/projects', priority: 0.7 },
    { route: 'arts/radio', priority: 0.7 },
    { route: 'arts/video', priority: 0.7 },
    { route: 'arts/gallery', priority: 0.7 },
    { route: 'media-space/news', priority: 0.8 },
    { route: 'media-space/blog', priority: 0.8 },
    { route: 'give-money/merch', priority: 0.7 },
    { route: 'give-money/donate', priority: 0.7 },
    { route: 'midiverb', priority: 0.6 },
    { route: 'legal', priority: 0.4 },
    { route: 'contact', priority: 0.5 },
    { route: 'git', priority: 0.4 },
  ]
  for (const { route, priority } of staticPages) push(route, priority)

  for (const release of await readReleaseSlugs('release-manifest.json')) {
    push(`arts/music/${release.slug}`, 0.8, release.lastmod)
  }
  for (const release of await readReleaseSlugs('analogue-manifest.json')) {
    push(`analogue/${release.slug}`, 0.8, release.lastmod)
  }
  for (const release of await readReleaseSlugs('exethyl-manifest.json')) {
    push(`exethyl/${release.slug}`, 0.8, release.lastmod)
  }
  for (const release of await readReleaseSlugs('unreleases-manifest.json')) {
    push(`unreleases/${release.slug}`, 0.8, release.lastmod)
  }

  try {
    const manifest = JSON.parse(await readFile(path.join(MANIFEST_DIR, 'shop-manifest.json'), 'utf-8'))
    for (const product of manifest.products ?? []) {
      if (typeof product?.slug === 'string' && product.slug) push(`give-money/merch/${product.slug}`, 0.7)
    }
  } catch (e) {
    console.error('Failed to read shop manifest:', e)
  }

  for (const slug of await readContentSlugs('news')) push(`media-space/news/${slug}`, 0.6)
  for (const slug of await readContentSlugs('blog')) push(`media-space/blog/${slug}`, 0.6)
  for (const slug of await readProjectSlugs()) push(`arts/projects/${slug}`, 0.6)

  const sections = [
    ['static pages', (u: SitemapUrl) => !/\/(arts\/music|analogue|exethyl|unreleases|give-money\/merch|media-space\/news|media-space\/blog)\//.test(u.loc)],
    ['music releases', (u: SitemapUrl) => /\/arts\/music\//.test(u.loc)],
    ['analogue releases', (u: SitemapUrl) => /\/analogue\//.test(u.loc)],
    ['exethyl releases', (u: SitemapUrl) => /\/exethyl\//.test(u.loc)],
    ['unreleases releases', (u: SitemapUrl) => /\/unreleases\//.test(u.loc)],
    ['shop products', (u: SitemapUrl) => /\/give-money\/merch\//.test(u.loc)],
    ['news posts', (u: SitemapUrl) => /\/media-space\/news\//.test(u.loc)],
    ['blog posts', (u: SitemapUrl) => /\/media-space\/blog\//.test(u.loc)],
    ['projects', (u: SitemapUrl) => /\/arts\/projects\//.test(u.loc)],
  ] as const

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sections
  .map(([label, predicate]) => {
    const group = urls.filter(predicate)
    if (group.length === 0) return ''
    return `  <!-- ${label} -->\n${group.map(urlEntry).join('\n')}`
  })
  .filter(Boolean)
  .join('\n')}
</urlset>
`

  await mkdir(path.dirname(OUT_PATH), { recursive: true })
  await writeFile(OUT_PATH, xml, 'utf-8')
  console.log(`Generated sitemap with ${urls.length} URLs (origin: ${ORIGIN})`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
