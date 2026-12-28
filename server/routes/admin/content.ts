import express from 'express'
import type { ContentStore, ArticleType } from '../../lib/content-store.js'
import { requireAdmin } from '../../middleware/require-auth.js'

function createArticleRouter(store: ContentStore, type: ArticleType) {
  const router = express.Router()

  router.get('/', async (_req, res) => {
    try {
      const list = store.listArticles(type).map(({ slug, title, excerpt, publishedAt }) => ({
        slug,
        title,
        excerpt,
        publishedAt,
      }))
      return res.status(200).json({ ok: true, en: list })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to list articles' })
    }
  })

  router.get('/:slug', async (req, res) => {
    try {
      const article = store.getArticle(type, req.params.slug || '')
      return res.status(200).json({ ok: true, en: article })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get article' })
    }
  })

  router.post('/', async (req, res) => {
    try {
      const data = req.body?.en as
        | { title?: string; slug?: string; excerpt?: string; publishedAt?: string; content?: string }
        | undefined
      const slug = typeof data?.slug === 'string' ? data.slug.trim() : ''
      if (!slug) return res.status(400).json({ ok: false, error: 'Slug is required' })
      if (!/^[a-z0-9][a-z0-9._-]*$/i.test(slug)) return res.status(400).json({ ok: false, error: 'Invalid slug' })
      const article = store.saveArticle(
        type,
        slug,
        {
          title: data?.title || slug,
          excerpt: data?.excerpt || '',
          publishedAt: data?.publishedAt || '',
          content: data?.content || '',
        },
        true,
      )
      return res.status(201).json({ ok: true, slug: article.slug })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create article'
      return res.status(500).json({ ok: false, error: message })
    }
  })

  router.put('/:slug', async (req, res) => {
    try {
      const data = req.body?.en as
        | { title?: string; excerpt?: string; publishedAt?: string; content?: string }
        | undefined
      store.saveArticle(type, req.params.slug || '', data ?? {})
      return res.status(200).json({ ok: true })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update article'
      return res.status(400).json({ ok: false, error: message })
    }
  })

  router.delete('/:slug', async (req, res) => {
    try {
      store.deleteArticle(type, req.params.slug || '')
      return res.status(200).json({ ok: true })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to delete article' })
    }
  })

  return router
}

export function createAdminContentRouter({ store }: { store: ContentStore }) {
  const router = express.Router()
  router.use(requireAdmin)

  router.use('/news', createArticleRouter(store, 'news'))
  router.use('/blog', createArticleRouter(store, 'blog'))

  router.get('/pages', async (_req, res) => {
    try {
      return res.status(200).json({ ok: true, en: store.listPageKeys() })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to list pages' })
    }
  })

  router.get('/pages/:pageKey', async (req, res) => {
    try {
      const { page, raw, source } = store.getPageRaw(req.params.pageKey || '')
      return res.status(200).json({ ok: true, en: { content: raw, page, source } })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to get page' })
    }
  })

  router.put('/pages/:pageKey', async (req, res) => {
    try {
      const key = req.params.pageKey || ''
      const data = req.body?.en as { page?: unknown; content?: string } | undefined
      if (!data || (data.page === undefined && typeof data.content !== 'string')) {
        return res.status(400).json({ ok: false, error: 'Page content is required' })
      }
      const saved =
        data.page !== undefined
          ? store.savePage(key, data.page)
          : store.savePageRaw(key, data.content || '')
      const raw = store.getPageRaw(key).raw
      return res.status(200).json({ ok: true, page: saved, content: raw })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update page'
      return res.status(500).json({ ok: false, error: message })
    }
  })

  router.post('/media', async (req, res) => {
    try {
      const result = store.uploadMedia({
        name: req.body?.name,
        dataUrl: req.body?.dataUrl,
      })
      return res.status(201).json({ ok: true, ...result })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed'
      return res.status(400).json({ ok: false, error: message })
    }
  })

  return router
}
