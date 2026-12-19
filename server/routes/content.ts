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

async function readCollection(contentRoot: string, lang: string, type: 'news' | 'blog') {
  const dir = path.join(contentRoot, lang, type)
  const files = await fs.readdir(dir)
  const items: Array<{ slug: string; title: string; excerpt: string; publishedAt: string; content: string }> = []
  for (const file of files) {
    if (!file.endsWith('.mdx')) continue
    const source = await fs.readFile(path.join(dir, file), 'utf-8')
    const { frontmatter, body } = parseMdx(source)
    const slug = frontmatter.slug?.trim() || getSlugFromPath(file)
    items.push({
      slug,
      title: frontmatter.title?.trim() || slug,
      excerpt: frontmatter.excerpt?.trim() || '',
      publishedAt: frontmatter.publishedAt?.trim() || '',
      content: body,
    })
  }
  items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  return items
}

export function createContentRouter({ contentRoot }: { contentRoot: string }) {
  const router = express.Router()

  router.get('/manifest', async (_req, res) => {
    try {
      const news = await readCollection(contentRoot, 'en', 'news').catch(() => [])
      const blog = await readCollection(contentRoot, 'en', 'blog').catch(() => [])
      const pages: Record<string, string> = {}
      try {
        const baseDir = path.join(contentRoot, 'en', 'base')
        for (const file of await fs.readdir(baseDir)) {
          if (!file.endsWith('.mdx')) continue
          const source = await fs.readFile(path.join(baseDir, file), 'utf-8')
          pages[file.replace(/\.mdx$/, '')] = parseMdx(source).body
        }
      } catch {}
      return res.status(200).json({ ok: true, news: { en: news }, blog: { en: blog }, pages: { en: pages } })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to build manifest' })
    }
  })

  router.get('/blog', async (_req, res) => {
    try {
      const posts = (await readCollection(contentRoot, 'en', 'blog')).map(({ slug, title, excerpt, publishedAt }) => ({
        slug,
        title,
        excerpt,
        publishedAt,
      }))
      return res.status(200).json({ ok: true, posts })
    } catch {
      return res.status(500).json({ ok: false, posts: [] })
    }
  })

  router.get('/:type/:slug', async (req, res) => {
    try {
      const { type } = req.params
      const slug = path.basename(req.params.slug || '')
      if (type !== 'news' && type !== 'blog') return res.status(404).json({ error: 'Not found' })
      let post: { slug: string; title: string; excerpt: string; publishedAt: string; content: string } | null = null
      try {
        const source = await fs.readFile(path.join(contentRoot, 'en', type, `${slug}.mdx`), 'utf-8')
        const { frontmatter, body } = parseMdx(source)
        post = {
          slug: frontmatter.slug?.trim() || slug,
          title: frontmatter.title?.trim() || slug,
          excerpt: frontmatter.excerpt?.trim() || '',
          publishedAt: frontmatter.publishedAt?.trim() || '',
          content: body,
        }
      } catch {}
      if (type === 'blog') return res.status(200).json({ ok: true, post })
      return res.status(200).json({ ok: true, en: post })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get article' })
    }
  })

  return router
}
