import express from 'express'
import path from 'node:path'
import fs from 'node:fs/promises'
import { requireAdmin } from '../../middleware/require-auth.js'

const LANG = 'en'

function serializeMdx(frontmatter: Record<string, string>, body: string): string {
  const fm = Object.entries(frontmatter)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
  return `---\n${fm}\n---\n\n${body.trim()}\n`
}

function parseMdx(source: string): { frontmatter: Record<string, string>; body: string } {
  const normalized = source.replace(/^\uFEFF/, '')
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
    const value = line.slice(sep + 1).trim().replace(/^['"]|['"]$/g, '')
    if (key) frontmatter[key] = value
  }
  return { frontmatter, body }
}

function createArticleRouter(contentRoot: string, type: 'news' | 'blog') {
  const router = express.Router()

  router.get('/', async (_req, res) => {
    try {
      const list: Array<{ slug: string; title: string; excerpt: string; publishedAt: string }> = []
      const dir = path.join(contentRoot, LANG, type)
      try {
        for (const file of await fs.readdir(dir)) {
          if (!file.endsWith('.mdx')) continue
          const source = await fs.readFile(path.join(dir, file), 'utf-8')
          const { frontmatter } = parseMdx(source)
          const slug = frontmatter.slug?.trim() || file.replace(/\.mdx$/, '')
          list.push({
            slug,
            title: frontmatter.title?.trim() || slug,
            excerpt: frontmatter.excerpt?.trim() || '',
            publishedAt: frontmatter.publishedAt?.trim() || '',
          })
        }
      } catch {}
      return res.status(200).json({ ok: true, en: list })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to list articles' })
    }
  })

  router.get('/:slug', async (req, res) => {
    try {
      const slug = path.basename(req.params.slug || '')
      let article: { slug: string; title: string; excerpt: string; publishedAt: string; content: string } | null = null
      try {
        const source = await fs.readFile(path.join(contentRoot, LANG, type, `${slug}.mdx`), 'utf-8')
        const { frontmatter, body } = parseMdx(source)
        article = {
          slug: frontmatter.slug?.trim() || slug,
          title: frontmatter.title?.trim() || slug,
          excerpt: frontmatter.excerpt?.trim() || '',
          publishedAt: frontmatter.publishedAt?.trim() || '',
          content: body,
        }
      } catch {}
      return res.status(200).json({ ok: true, en: article })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get article' })
    }
  })

  router.post('/', async (req, res) => {
    try {
      const data = req.body?.en as { title?: string; slug?: string; excerpt?: string; publishedAt?: string; content?: string } | undefined
      const slug = path.basename(data?.slug || '')
      if (!slug) return res.status(400).json({ ok: false, error: 'Slug is required' })
      const dir = path.join(contentRoot, LANG, type)
      await fs.mkdir(dir, { recursive: true })
      const fm: Record<string, string> = { title: data?.title || slug, slug }
      if (data?.excerpt) fm.excerpt = data.excerpt
      if (data?.publishedAt) fm.publishedAt = data.publishedAt
      await fs.writeFile(path.join(dir, `${slug}.mdx`), serializeMdx(fm, data?.content || ''), 'utf-8')
      return res.status(201).json({ ok: true, slug })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to create article' })
    }
  })

  router.put('/:slug', async (req, res) => {
    try {
      const slug = path.basename(req.params.slug || '')
      const data = req.body?.en as { title?: string; excerpt?: string; publishedAt?: string; content?: string } | undefined
      const filePath = path.join(contentRoot, LANG, type, `${slug}.mdx`)
      let existing: { frontmatter: Record<string, string>; body: string } = { frontmatter: {}, body: '' }
      try {
        existing = parseMdx(await fs.readFile(filePath, 'utf-8'))
      } catch {}
      const fm: Record<string, string> = {
        ...existing.frontmatter,
        slug,
        ...(data?.title ? { title: data.title } : {}),
        ...(data?.excerpt ? { excerpt: data.excerpt } : {}),
        ...(data?.publishedAt ? { publishedAt: data.publishedAt } : {}),
      }
      const body = data?.content !== undefined ? data.content : existing.body
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, serializeMdx(fm, body), 'utf-8')
      return res.status(200).json({ ok: true })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to update article' })
    }
  })

  router.delete('/:slug', async (req, res) => {
    try {
      const slug = path.basename(req.params.slug || '')
      await fs.unlink(path.join(contentRoot, LANG, type, `${slug}.mdx`)).catch(() => {})
      return res.status(200).json({ ok: true })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to delete article' })
    }
  })

  return router
}

export function createAdminContentRouter({ contentRoot }: { contentRoot: string }) {
  const router = express.Router()
  router.use(requireAdmin)

  router.use('/news', createArticleRouter(contentRoot, 'news'))
  router.use('/blog', createArticleRouter(contentRoot, 'blog'))

  router.get('/pages', async (_req, res) => {
    try {
      const pages: string[] = []
      try {
        const dir = path.join(contentRoot, LANG, 'base')
        const files = await fs.readdir(dir)
        pages.push(...files.filter((f) => f.endsWith('.mdx')).map((f) => f.replace(/\.mdx$/, '')))
      } catch {}
      return res.status(200).json({ ok: true, en: pages })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to list pages' })
    }
  })

  router.get('/pages/:pageKey', async (req, res) => {
    try {
      const pageKey = path.basename(req.params.pageKey || '')
      let page: { content: string } | null = null
      try {
        const source = await fs.readFile(path.join(contentRoot, LANG, 'base', `${pageKey}.mdx`), 'utf-8')
        page = { content: parseMdx(source).body }
      } catch {}
      return res.status(200).json({ ok: true, en: page })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get page' })
    }
  })

  router.put('/pages/:pageKey', async (req, res) => {
    try {
      const pageKey = path.basename(req.params.pageKey || '')
      const data = req.body?.en as { content?: string } | undefined
      if (!data) return res.status(400).json({ ok: false, error: 'Content is required' })
      const filePath = path.join(contentRoot, LANG, 'base', `${pageKey}.mdx`)
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, (data.content || '') + '\n', 'utf-8')
      return res.status(200).json({ ok: true })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to update page' })
    }
  })

  return router
}
