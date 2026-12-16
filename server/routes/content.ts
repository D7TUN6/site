import express from 'express'
import path from 'node:path'
import fs from 'node:fs/promises'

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

function getSlugFromPath(filePath: string): string {
  return filePath.split('/').pop()?.replace(/\.mdx$/, '') ?? ''
}

export function createContentRouter({ contentRoot }: { contentRoot: string }) {
  const router = express.Router()

  router.get('/manifest', async (_req, res) => {
    try {
      const result: {
        news: Record<string, Array<{ slug: string; title: string; excerpt: string; publishedAt: string; content: string }>>
        blog: Record<string, Array<{ slug: string; title: string; excerpt: string; publishedAt: string; content: string }>>
        pages: Record<string, Record<string, string>>
      } = { news: { en: [], ru: [] }, blog: { en: [], ru: [] }, pages: { en: {}, ru: {} } }

      for (const lang of ['en', 'ru'] as const) {
        // News
        const newsDir = path.join(contentRoot, lang, 'news')
        try {
          const files = await fs.readdir(newsDir)
          for (const file of files) {
            if (!file.endsWith('.mdx')) continue
            const source = await fs.readFile(path.join(newsDir, file), 'utf-8')
            const { frontmatter, body } = parseMdx(source)
            const slug = frontmatter.slug?.trim() || getSlugFromPath(file)
            result.news[lang].push({
              slug,
              title: frontmatter.title?.trim() || slug,
              excerpt: frontmatter.excerpt?.trim() || '',
              publishedAt: frontmatter.publishedAt?.trim() || '',
              content: body,
            })
          }
          result.news[lang].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        } catch {}

        // Blog
        const blogDir = path.join(contentRoot, lang, 'blog')
        try {
          const files = await fs.readdir(blogDir)
          for (const file of files) {
            if (!file.endsWith('.mdx')) continue
            const source = await fs.readFile(path.join(blogDir, file), 'utf-8')
            const { frontmatter, body } = parseMdx(source)
            const slug = frontmatter.slug?.trim() || getSlugFromPath(file)
            result.blog[lang].push({
              slug,
              title: frontmatter.title?.trim() || slug,
              excerpt: frontmatter.excerpt?.trim() || '',
              publishedAt: frontmatter.publishedAt?.trim() || '',
              content: body,
            })
          }
          result.blog[lang].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        } catch {}

        // Pages
        const baseDir = path.join(contentRoot, lang, 'base')
        try {
          const files = await fs.readdir(baseDir)
          for (const file of files) {
            if (!file.endsWith('.mdx')) continue
            const source = await fs.readFile(path.join(baseDir, file), 'utf-8')
            const { body } = parseMdx(source)
            result.pages[lang][file.replace(/\.mdx$/, '')] = body
          }
        } catch {}
      }

      return res.status(200).json({ ok: true, ...result })
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Failed to build manifest' })
    }
  })

  router.get('/blog', async (req, res) => {
    const lang = req.query.lang === 'ru' ? 'ru' : 'en'
    try {
      const blogDir = path.join(contentRoot, lang, 'blog')
      const files = await fs.readdir(blogDir)
      const posts = []
      for (const file of files) {
        if (!file.endsWith('.mdx')) continue
        const source = await fs.readFile(path.join(blogDir, file), 'utf-8')
        const { frontmatter } = parseMdx(source)
        const slug = frontmatter.slug?.trim() || getSlugFromPath(file)
        posts.push({
          slug,
          title: frontmatter.title?.trim() || slug,
          excerpt: frontmatter.excerpt?.trim() || '',
          publishedAt: frontmatter.publishedAt?.trim() || '',
        })
      }
      posts.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
      return res.status(200).json({ ok: true, posts })
    } catch {
      return res.status(500).json({ ok: false, posts: [] })
    }
  })

  // GET single article from public API
  router.get('/:type/:slug', async (req, res) => {
    try {
      const { type } = req.params
      const slug = path.basename(req.params.slug || '')
      if (type !== 'news' && type !== 'blog') return res.status(404).json({ error: 'Not found' })
      const result: Record<string, { slug: string; title: string; excerpt: string; publishedAt: string; content: string } | null> = { en: null, ru: null }
      for (const lang of ['en', 'ru'] as const) {
        const filePath = path.join(contentRoot, lang, type, `${slug}.mdx`)
        try {
          const source = await fs.readFile(filePath, 'utf-8')
          const { frontmatter, body } = parseMdx(source)
          result[lang] = {
            slug: frontmatter.slug?.trim() || slug,
            title: frontmatter.title?.trim() || slug,
            excerpt: frontmatter.excerpt?.trim() || '',
            publishedAt: frontmatter.publishedAt?.trim() || '',
            content: body,
          }
        } catch {}
      }
      if (type === 'blog' && typeof req.query.lang === 'string') {
        const lang = req.query.lang === 'ru' ? 'ru' : 'en'
        return res.status(200).json({ ok: true, post: result[lang] })
      }
      return res.status(200).json({ ok: true, ...result })
    } catch (err) {
      return res.status(500).json({ ok: false, error: 'Failed to get article' })
    }
  })

  return router
}
