import { Router } from 'express'
import { AutoEqService } from '../lib/autoeq-service.js'

export function createEqRouter(cacheDir: string) {
  const router = Router()
  const service = new AutoEqService(cacheDir)

  router.get('/eq/search', async (req, res) => {
    try {
      const q = (req.query.q as string) || ''
      const results = await service.search(q)
      res.json({ results })
    } catch (err) {
      res.status(500).json({ error: 'Search failed', detail: err instanceof Error ? err.message : 'Unknown' })
    }
  })

  router.get('/eq/profile', async (req, res) => {
    try {
      const id = req.query.id as string
      if (!id) {
        res.status(400).json({ error: 'Missing id parameter' })
        return
      }

      const profile = await service.getProfile(id)
      res.json(profile)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown'
      if (msg.startsWith('Profile not found')) {
        res.status(404).json({ error: msg })
      } else if (msg.startsWith('Invalid profile')) {
        res.status(400).json({ error: msg })
      } else {
        res.status(500).json({ error: 'Profile fetch failed', detail: msg })
      }
    }
  })

  return router
}
