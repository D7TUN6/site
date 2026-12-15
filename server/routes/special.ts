import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { getSpecialData, localizeSpecial } from '../lib/special-content.js'
import { subscribeSpecialEvents } from '../lib/special-events.js'

export function createSpecialRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()
  const resolveLang = (value: unknown) => value === 'ru' ? 'ru' : 'en'

  router.get('/', (req, res) => {
    const lang = resolveLang(req.query.lang)
    res.set('Cache-Control', 'no-cache')
    return res.json({ ok: true, lang, special: localizeSpecial(getSpecialData(db), lang) })
  })

  router.get('/events', (req, res) => {
    const lang = resolveLang(req.query.lang)
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    })
    res.flushHeaders()
    const send = (data: ReturnType<typeof getSpecialData>) => {
      res.write(`data: ${JSON.stringify({ ok: true, lang, special: localizeSpecial(data, lang) })}\n\n`)
    }
    res.write(':connected\n\n')
    const unsubscribe = subscribeSpecialEvents(send)
    const heartbeat = setInterval(() => res.write(':heartbeat\n\n'), 30_000)
    req.on('close', () => {
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  return router
}
