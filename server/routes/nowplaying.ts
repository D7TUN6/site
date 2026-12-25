import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import {
  getNowListening,
  ingestNowListening,
  nowListeningIngestToken,
  type NowListeningIngest,
} from '../lib/nowplaying.js'

function tokenMatches(provided: string, expected: string): boolean {
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function createNowPlayingRouter(): Router {
  const router = Router()

  router.get('/', (_req, res) => {
    res.set('Cache-Control', 'no-store')
    const result = getNowListening()
    res.json({ ...result, serverTsMs: Date.now() })
  })

  router.post('/ingest', async (req, res) => {
    const expected = nowListeningIngestToken()
    if (!expected) {
      res.status(503).json({ error: 'ingest token not configured' })
      return
    }
    const auth = req.headers.authorization || ''
    const provided = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
    if (!provided || !tokenMatches(provided, expected)) {
      res.status(401).json({ error: 'unauthorized' })
      return
    }
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as NowListeningIngest
    const state = await ingestNowListening(body)
    res.set('Cache-Control', 'no-store')
    res.json({ ok: true, state })
  })

  return router
}

export function generateIngestToken(): string {
  return randomBytes(24).toString('hex')
}
