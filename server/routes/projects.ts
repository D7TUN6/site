import express from 'express'
import type { ProjectStore } from '../lib/project-store.js'
import type { GameStatusService } from '../lib/game-status.js'

export function createProjectsRouter({
  store,
  statusService,
}: {
  store: ProjectStore
  statusService: GameStatusService
}) {
  const router = express.Router()

  router.get('/', (_req, res) => {
    try {
      const projects = store.listProjects()
      res.set('Cache-Control', 'no-store')
      return res.status(200).json({ ok: true, projects })
    } catch {
      return res.status(500).json({ ok: false, projects: [], error: 'Failed to list projects' })
    }
  })

  router.get('/:slug/status', async (req, res) => {
    try {
      const project = store.getProject(req.params.slug || '')
      if (!project) return res.status(404).json({ ok: false, error: 'Project not found' })
      const status = await statusService.getStatus(project)
      res.set('Cache-Control', 'no-store')
      return res.status(200).json(status)
    } catch {
      return res.status(500).json({ ok: false, online: false, error: 'Failed to query server status' })
    }
  })

  router.get('/:slug', (req, res) => {
    try {
      const project = store.getProject(req.params.slug || '')
      if (!project) return res.status(404).json({ ok: false, error: 'Project not found' })
      res.set('Cache-Control', 'no-store')
      return res.status(200).json({ ok: true, project })
    } catch {
      return res.status(500).json({ ok: false, error: 'Failed to load project' })
    }
  })

  return router
}
