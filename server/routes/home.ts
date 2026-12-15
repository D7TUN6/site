import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Router } from 'express'
import { getSystemTelemetry } from '../lib/system-telemetry.js'
import { getActiveNodes } from '../lib/active-nodes.js'
import { getGithubStats } from '../lib/github-stats.js'

// JSON written every minute by the root-side systemd service
// `d7tun6-production-status.service` (see
// ~/files/system/hosts/server/modules/production/status.nix).
const PRODUCTION_STATUS_FILE = () => join(process.cwd(), 'server', 'generated', 'production-status.json')
const PRODUCTION_STALE_MS = 150_000

// Homepage data endpoints: system telemetry + backend-cached GitHub profile
// stats. These are feature-agnostic and cheap, just Nginx-friendly.
export function createHomeRouter() {
  const router = Router()

  router.get('/system', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache')
    res.json({ ok: true, ...(await getSystemTelemetry()), activeNodes: getActiveNodes() })
  })

  router.get('/github', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache')
    const result = await getGithubStats()
    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error || 'GitHub stats unavailable' })
      return
    }
    res.json({ ok: true, stale: Boolean(result.stale), stats: result.stats, latestCommits: result.latestCommits })
  })

  router.get('/production', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache')
    try {
      const data = JSON.parse(readFileSync(PRODUCTION_STATUS_FILE(), 'utf8'))
      if (!data || data.ok !== true || !Array.isArray(data.services)) throw new Error('bad production-status file')
      const services = data.services.filter((s: { group?: string }) => s?.group !== 'ai')
      res.json({ ...data, ok: true, stale: Date.now() - Number(data.generatedAt) > PRODUCTION_STALE_MS, services })
    } catch {
      res.status(503).json({ ok: false, error: 'production status unavailable' })
    }
  })

  return router
}
