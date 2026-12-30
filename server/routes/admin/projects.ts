import express from 'express'
import type { ProjectStore } from '../../lib/project-store.js'
import { requireAdmin } from '../../middleware/require-auth.js'

export function createAdminProjectsRouter({ store }: { store: ProjectStore }) {
  const router = express.Router()
  router.use(requireAdmin)

  router.get('/', (_req, res) => {
    try {
      const projects = store.listProjects()
      return res.status(200).json({ ok: true, projects })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to list projects' })
    }
  })

  router.get('/:slug', (req, res) => {
    try {
      const item = store.getProjectRaw(req.params.slug || '')
      if (!item) return res.status(404).json({ ok: false, error: 'Project not found' })
      return res.status(200).json({ ok: true, project: item.project, content: item.content, source: item.source })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to load project' })
    }
  })

  router.put('/:slug', (req, res) => {
    try {
      const slug = req.params.slug || ''
      const data = req.body?.en ?? req.body
      if (!data || (data.project === undefined && typeof data.content !== 'string')) {
        return res.status(400).json({ ok: false, error: 'Project data or MDX content is required' })
      }
      const saved =
        data.project !== undefined
          ? store.saveProject(slug, data.project)
          : store.saveProjectRaw(slug, data.content as string)
      const raw = store.getProjectRaw(saved.slug)
      return res.status(200).json({
        ok: true,
        project: saved,
        content: raw?.content ?? '',
        source: raw?.source ?? 'data',
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save project'
      return res.status(400).json({ ok: false, error: message })
    }
  })

  return router
}
