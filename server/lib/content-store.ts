import crypto from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, statSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import {
  CONTENT_PAGE_KEYS,
  emptyContentPage,
  parseContentMdx,
  sanitizeContentPage,
  serializeContentPage,
  type ContentPage,
} from '../../shared/content-model.js'

export type ArticleType = 'news' | 'blog'
export type StoredArticle = {
  slug: string
  title: string
  excerpt: string
  publishedAt: string
  content: string
}

const SAFE_KEY = /^[a-z0-9][a-z0-9.-]*$/i
const SAFE_SLUG = /^[a-z0-9][a-z0-9._-]*$/i

function safeKey(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const key = path.basename(value.trim())
  return SAFE_KEY.test(key) ? key : null
}

function safeSlug(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const slug = path.basename(value.trim())
  return SAFE_SLUG.test(slug) ? slug : null
}

function serializeArticle(frontmatter: Record<string, string>, body: string): string {
  const fm = Object.entries(frontmatter)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
  return `---\n${fm}\n---\n\n${body.trim()}\n`
}

function parseArticle(source: string): { frontmatter: Record<string, string>; body: string } {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return { frontmatter: {}, body: normalized.trim() }
  const endIndex = normalized.indexOf('\n---\n', 4)
  if (endIndex === -1) return { frontmatter: {}, body: normalized.trim() }
  const raw = normalized.slice(4, endIndex)
  const body = normalized.slice(endIndex + 5).trim()
  const frontmatter: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const sep = line.indexOf(':')
    if (sep === -1) continue
    const key = line.slice(0, sep).trim()
    const value = line
      .slice(sep + 1)
      .trim()
      .replace(/^['"]|['"]$/g, '')
    if (key) frontmatter[key] = value
  }
  return { frontmatter, body }
}

/**
 * Persistent content store. Seed MDX files live in the read-only image
 * (`content/`), every admin write goes to the mounted data volume so edits
 * survive deploys and container recreates.
 */
export function createContentStore(opts: { seedRoot: string; dataRoot: string }) {
  const seedRoot = opts.seedRoot
  const dataRoot = opts.dataRoot
  const pagesDir = path.join(dataRoot, 'pages')
  const mediaDir = path.join(dataRoot, 'media')
  const deletedArticlesPath = path.join(dataRoot, 'deleted-articles.json')

  function ensureDir(dir: string) {
    mkdirSync(dir, { recursive: true })
  }

  function readDeletedArticles(): Record<string, string[]> {
    try {
      const raw = JSON.parse(readFileSync(deletedArticlesPath, 'utf8'))
      if (raw && typeof raw === 'object') {
        const out: Record<string, string[]> = {}
        for (const type of ['news', 'blog']) {
          const list = Array.isArray(raw[type]) ? raw[type] : []
          out[type] = list.filter((slug: unknown) => typeof slug === 'string' && SAFE_SLUG.test(slug))
        }
        return out
      }
    } catch {}
    return { news: [], blog: [] }
  }

  function writeDeletedArticles(data: Record<string, string[]>) {
    ensureDir(dataRoot)
    writeFileSync(deletedArticlesPath, JSON.stringify(data, null, 2), 'utf8')
  }

  function pageSeedPath(key: string) {
    return path.join(seedRoot, 'pages', `${key}.mdx`)
  }
  function pageDataPath(key: string) {
    return path.join(pagesDir, `${key}.mdx`)
  }

  function getPage(keyInput: string): ContentPage {
    const key = safeKey(keyInput) ?? 'whois'
    const dataFile = pageDataPath(key)
    if (existsSync(dataFile)) {
      return parseContentMdx(readFileSync(dataFile, 'utf8'), key)
    }
    const seedFile = pageSeedPath(key)
    if (existsSync(seedFile)) {
      return parseContentMdx(readFileSync(seedFile, 'utf8'), key)
    }
    return emptyContentPage(key, key)
  }

  function getPageRaw(keyInput: string): { page: ContentPage; raw: string; source: 'data' | 'seed' | 'empty' } {
    const key = safeKey(keyInput) ?? 'whois'
    const dataFile = pageDataPath(key)
    if (existsSync(dataFile)) {
      const raw = readFileSync(dataFile, 'utf8')
      return { page: parseContentMdx(raw, key), raw, source: 'data' }
    }
    const seedFile = pageSeedPath(key)
    if (existsSync(seedFile)) {
      const raw = readFileSync(seedFile, 'utf8')
      return { page: parseContentMdx(raw, key), raw, source: 'seed' }
    }
    const page = emptyContentPage(key, key)
    return { page, raw: serializeContentPage(page), source: 'empty' }
  }

  function savePage(keyInput: string, input: unknown): ContentPage {
    const key = safeKey(keyInput) ?? 'whois'
    const page = sanitizeContentPage({ ...(input as Record<string, unknown>), key }, key)
    ensureDir(pagesDir)
    const dest = pageDataPath(key)
    const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, serializeContentPage(page), 'utf8')
    try {
      renameSync(tmp, dest)
    } catch {
      writeFileSync(dest, serializeContentPage(page), 'utf8')
      try { unlinkSync(tmp) } catch {}
    }
    return page
  }

  function savePageRaw(keyInput: string, raw: string): ContentPage {
    const key = safeKey(keyInput) ?? 'whois'
    const parsed = parseContentMdx(raw, key)
    const page = sanitizeContentPage({ ...parsed, key }, key)
    ensureDir(pagesDir)
    writeFileSync(pageDataPath(key), serializeContentPage(page), 'utf8')
    return page
  }

  function listPageKeys(): string[] {
    return [...CONTENT_PAGE_KEYS]
  }

  function uploadMedia(payload: { name?: unknown; dataUrl?: unknown }): { url: string; filename: string } {
    const dataUrl = typeof payload.dataUrl === 'string' ? payload.dataUrl : ''
    const match = /^data:(image\/(?:png|jpeg|webp|gif|avif|svg\+xml));base64,([a-zA-Z0-9+/=\s]+)$/.exec(dataUrl)
    if (!match) throw new Error('Only image uploads (png, jpeg, webp, gif, avif, svg) are supported')
    const mime = match[1]
    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0) throw new Error('Empty upload')
    if (buf.length > 12 * 1024 * 1024) throw new Error('Image is too large (max 12 MB)')
    const mimeExt: Record<string, string> = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/webp': '.webp',
      'image/gif': '.gif',
      'image/avif': '.avif',
      'image/svg+xml': '.svg',
    }
    const rawName = typeof payload.name === 'string' ? path.basename(payload.name) : ''
    const rawExt = path.extname(rawName).toLowerCase()
    const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg'])
    const ext = allowed.has(rawExt) ? rawExt : mimeExt[mime]
    const base =
      path
        .basename(rawName, path.extname(rawName))
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'image'
    const digest = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12)
    const filename = `${base}-${digest}${ext}`
    ensureDir(mediaDir)
    writeFileSync(path.join(mediaDir, filename), buf)
    return { url: `/api/content/media/${filename}`, filename }
  }

  function mediaFilePath(nameInput: string): string | null {
    const name = path.basename(nameInput || '')
    if (!name || name !== nameInput || name.startsWith('.')) return null
    const file = path.join(mediaDir, name)
    if (!existsSync(file) || !statSync(file).isFile()) return null
    return file
  }

  function articleSeedDir(type: ArticleType) {
    return path.join(seedRoot, 'mdx', 'en', type)
  }
  function articleDataDir(type: ArticleType) {
    return path.join(dataRoot, type)
  }
  function readArticleFile(file: string, fallbackSlug: string): StoredArticle {
    const source = readFileSync(file, 'utf8')
    const { frontmatter, body } = parseArticle(source)
    return {
      slug: frontmatter.slug?.trim() || fallbackSlug,
      title: frontmatter.title?.trim() || fallbackSlug,
      excerpt: frontmatter.excerpt?.trim() || '',
      publishedAt: frontmatter.publishedAt?.trim() || '',
      content: body,
    }
  }

  function listArticles(type: ArticleType): StoredArticle[] {
    const bySlug = new Map<string, StoredArticle>()
    const deleted = new Set(readDeletedArticles()[type] || [])
    for (const [dir, isData] of [
      [articleDataDir(type), true],
      [articleSeedDir(type), false],
    ] as const) {
      try {
        for (const file of readdirSync(dir)) {
          if (!file.endsWith('.mdx')) continue
          const slugFromFile = file.replace(/\.mdx$/, '')
          if (deleted.has(slugFromFile) && !isData) continue
          try {
            const article = readArticleFile(path.join(dir, file), slugFromFile)
            if (isData) bySlug.set(slugFromFile, article)
            else if (!bySlug.has(slugFromFile) && !deleted.has(article.slug)) bySlug.set(slugFromFile, article)
          } catch {}
        }
      } catch {}
    }
    return [...bySlug.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  }

  function getArticle(type: ArticleType, slugInput: string): StoredArticle | null {
    const slug = safeSlug(slugInput)
    if (!slug) return null
    const dataFile = path.join(articleDataDir(type), `${slug}.mdx`)
    if (existsSync(dataFile)) return readArticleFile(dataFile, slug)
    const deleted = new Set(readDeletedArticles()[type] || [])
    if (deleted.has(slug)) return null
    const seedFile = path.join(articleSeedDir(type), `${slug}.mdx`)
    if (existsSync(seedFile)) return readArticleFile(seedFile, slug)
    return null
  }

  function saveArticle(
    type: ArticleType,
    slugInput: string,
    data: { title?: string; excerpt?: string; publishedAt?: string; content?: string },
    create = false,
  ): StoredArticle {
    const slug = safeSlug(slugInput)
    if (!slug) throw new Error('Invalid slug')
    const existing = getArticle(type, slug)
    if (create && existing && existsSync(path.join(articleDataDir(type), `${slug}.mdx`))) {
      throw new Error('Article already exists')
    }
    const fm: Record<string, string> = {
      title: data.title || existing?.title || slug,
      slug,
    }
    const excerpt = data.excerpt !== undefined ? data.excerpt : existing?.excerpt
    if (excerpt) fm.excerpt = excerpt
    const publishedAt = data.publishedAt !== undefined ? data.publishedAt : existing?.publishedAt
    if (publishedAt) fm.publishedAt = publishedAt
    const body = data.content !== undefined ? data.content : existing?.content || ''
    ensureDir(articleDataDir(type))
    writeFileSync(path.join(articleDataDir(type), `${slug}.mdx`), serializeArticle(fm, body), 'utf8')
    const deleted = readDeletedArticles()
    deleted[type] = (deleted[type] || []).filter((s) => s !== slug)
    writeDeletedArticles(deleted)
    return {
      slug,
      title: fm.title,
      excerpt: fm.excerpt || '',
      publishedAt: fm.publishedAt || '',
      content: body,
    }
  }

  function deleteArticle(type: ArticleType, slugInput: string): boolean {
    const slug = safeSlug(slugInput)
    if (!slug) return false
    try {
      unlinkSync(path.join(articleDataDir(type), `${slug}.mdx`))
    } catch {}
    const deleted = readDeletedArticles()
    if (existsSync(path.join(articleSeedDir(type), `${slug}.mdx`))) {
      const list = new Set(deleted[type] || [])
      list.add(slug)
      deleted[type] = [...list]
      writeDeletedArticles(deleted)
    }
    return true
  }

  return {
    seedRoot,
    dataRoot,
    pagesDir,
    mediaDir,
    getPage,
    getPageRaw,
    savePage,
    savePageRaw,
    listPageKeys,
    uploadMedia,
    mediaFilePath,
    listArticles,
    getArticle,
    saveArticle,
    deleteArticle,
  }
}

export type ContentStore = ReturnType<typeof createContentStore>
