import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireAdmin } from '../../middleware/require-auth.js'
import { enforceSameOrigin } from '../../lib/request-origin.js'

export function createadminartistsrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/', requireAdmin, (req, res) => {
    try {
      const rows = db.prepare(
        "select id, user_id, name, slug, bio, avatar_url, status, verified, feedback_message, created_at from artists order by name asc"
      ).all() as Array<{ id: number; user_id: number | null; name: string; slug: string; bio: string; avatar_url: string; status: string; verified: number; feedback_message: string; created_at: number }>
      return res.json({ ok: true, artists: rows })
    } catch (err) {
      console.error('admin artists list failed', err)
      return res.status(500).json({ error: 'failed to list artists' })
    }
  })

  router.put('/:id/verify', requireAdmin, enforceSameOrigin, (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const verified = req.body?.verified === true ? 1 : 0
      db.prepare("update artists set verified = ? where id = ?").run(verified, id)
      return res.json({ ok: true, verified: Boolean(verified) })
    } catch (err) {
      console.error('admin artists verify failed', err)
      return res.status(500).json({ error: 'failed to update artist verification' })
    }
  })

  return router
}
