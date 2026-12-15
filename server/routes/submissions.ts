import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireUser } from '../middleware/require-auth.js'

const validtypes = new Set(['artist_registration', 'release', 'media_photo', 'media_video', 'shop_product'])

export function createsubmissionsrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.post('/', requireUser, (req, res) => {
    try {
      const type = typeof req.body?.type === 'string' ? req.body.type : ''
      if (!validtypes.has(type)) return res.status(400).json({ error: 'invalid submission type' })

      const data = typeof req.body?.data === 'object' && req.body?.data !== null ? req.body.data : {}
      const now = Date.now()

      const result = db.prepare(
        "insert into submissions (user_id, type, status, data, feedback, created_at) values (?, ?, 'pending', ?, '', ?)"
      ).run(req.user!.id, type, JSON.stringify(data), now)

      return res.status(201).json({ ok: true, id: Number(result.lastInsertRowid) })
    } catch (err) {
      console.error('submissions create failed', err)
      return res.status(500).json({ error: 'failed to create submission' })
    }
  })

  router.get('/:id', requireUser, (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const row = db.prepare(
        "select id, user_id, type, status, data, feedback, scheduled_at, created_at from submissions where id = ?"
      ).get(id) as { id: number; user_id: number; type: string; status: string; data: string; feedback: string; scheduled_at: number | null; created_at: number } | undefined

      if (!row) return res.status(404).json({ error: 'not found' })
      if (row.user_id !== req.user!.id) return res.status(403).json({ error: 'forbidden' })

      let parsed: unknown
      try { parsed = JSON.parse(row.data) } catch { parsed = {} }

      return res.json({
        ok: true,
        submission: {
          id: row.id,
          type: row.type,
          status: row.status,
          data: parsed,
          feedback: row.feedback,
          scheduledAt: row.scheduled_at,
          createdAt: row.created_at,
        }
      })
    } catch (err) {
      console.error('submissions get failed', err)
      return res.status(500).json({ error: 'failed to get submission' })
    }
  })

  router.put('/:id', requireUser, (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const row = db.prepare(
        "select id, user_id, type, status from submissions where id = ?"
      ).get(id) as { id: number; user_id: number; type: string; status: string } | undefined

      if (!row) return res.status(404).json({ error: 'not found' })
      if (row.user_id !== req.user!.id) return res.status(403).json({ error: 'forbidden' })
      if (row.status !== 'rejected') return res.status(400).json({ error: 'can only update rejected submissions' })

      const type = typeof req.body?.type === 'string' ? req.body.type : row.status
      const data = typeof req.body?.data === 'object' && req.body?.data !== null ? req.body.data : {}
      const now = Date.now()

      db.prepare(
        "update submissions set type = ?, data = ?, status = 'pending', feedback = '', created_at = ? where id = ?"
      ).run(type, JSON.stringify(data), now, id)

      return res.json({ ok: true })
    } catch (err) {
      console.error('submissions update failed', err)
      return res.status(500).json({ error: 'failed to update submission' })
    }
  })

  return router
}
