import express from 'express'
import type { ContentStore } from '../lib/content-store.js'

const LANG = 'en'

export function createContentRouter({ store }: { store: ContentStore }) {
  const router = express.Router()

  router.get('/pages/:pageKey', (req, res) => {
    try {
      const { page, source } = store.getPageRaw(req.params.pageKey || '')
      res.set('Cache-Control', 'no-store')
      return res.status(200).json({ ok: true, page, source })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to load page' })
    }
  })

  router.get('/media/:name', (req, res) => {
    try {
      const file = store.mediaFilePath(req.params.name || '')
      if (!file) return res.status(404).json({ ok: false, error: 'Not found' })
      res.set('Cache-Control', 'public, max-age=31536000, immutable')
      return res.sendFile(file)
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to load media' })
    }
  })

  router.get('/manifest', async (_req, res) => {
    try {
      const news = store.listArticles('news').map((item) => ({ ...item }))
      const blog = store.listArticles('blog').map((item) => ({ ...item }))
      const pages: Record<string, string> = {}
      for (const key of store.listPageKeys()) {
        pages[key] = store.getPageRaw(key).raw
      }
      return res.status(200).json({ ok: true, news: { [LANG]: news }, blog: { [LANG]: blog }, pages: { [LANG]: pages } })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to build manifest' })
    }
  })

  router.get('/blog', async (_req, res) => {
    try {
      const posts = store.listArticles('blog').map(({ slug, title, excerpt, publishedAt }) => ({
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

  router.get('/news', async (_req, res) => {
    try {
      const posts = store.listArticles('news').map(({ slug, title, excerpt, publishedAt }) => ({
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
      const type = req.params.type
      if (type !== 'news' && type !== 'blog') return res.status(404).json({ error: 'Not found' })
      const post = store.getArticle(type, req.params.slug || '')
      if (type === 'blog') return res.status(200).json({ ok: true, post })
      return res.status(200).json({ ok: true, en: post })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get article' })
    }
  })

  return router
}
