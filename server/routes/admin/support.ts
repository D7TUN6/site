import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireAdmin } from '../../middleware/require-auth.js'
import { enforceSameOrigin } from '../../lib/request-origin.js'

export function createadminsupportrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  // list all tickets
  router.get('/', requireAdmin, (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      let rows: Array<Record<string, unknown>>
      if (['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
        rows = db.prepare(
          "select t.id, t.user_id, t.subject, t.message, t.category, t.status, t.admin_notes, t.created_at, t.updated_at, u.email as user_email from support_tickets t left join users u on u.id = t.user_id where t.status = ? order by t.created_at desc"
        ).all(status) as Array<Record<string, unknown>>
      } else {
        rows = db.prepare(
          "select t.id, t.user_id, t.subject, t.message, t.category, t.status, t.admin_notes, t.created_at, t.updated_at, u.email as user_email from support_tickets t left join users u on u.id = t.user_id order by t.created_at desc"
        ).all() as Array<Record<string, unknown>>
      }

      const tickets = rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        subject: r.subject,
        message: r.message,
        category: r.category,
        status: r.status,
        adminNotes: r.admin_notes,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        userEmail: r.user_email,
      }))

      return res.json({ ok: true, tickets })
    } catch (err) {
      console.error('admin support tickets list failed', err)
      return res.status(500).json({ error: 'failed to list tickets' })
    }
  })

  // update ticket status / admin notes
  router.put('/:id', requireAdmin, enforceSameOrigin, (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const status = typeof req.body?.status === 'string' ? req.body.status.trim() : ''
      const adminNotes = typeof req.body?.adminNotes === 'string' ? req.body.adminNotes.trim() : ''

      if (status && !['open', 'in_progress', 'resolved', 'closed'].includes(status)) {
        return res.status(400).json({ error: 'invalid status' })
      }

      const now = Date.now()

      if (status && adminNotes) {
        db.prepare("update support_tickets set status = ?, admin_notes = ?, updated_at = ? where id = ?").run(status, adminNotes, now, id)
      } else if (status) {
        db.prepare("update support_tickets set status = ?, updated_at = ? where id = ?").run(status, now, id)
      } else if (adminNotes) {
        db.prepare("update support_tickets set admin_notes = ?, updated_at = ? where id = ?").run(adminNotes, now, id)
      } else {
        return res.status(400).json({ error: 'nothing to update' })
      }

      return res.json({ ok: true })
    } catch (err) {
      console.error('admin support ticket update failed', err)
      return res.status(500).json({ error: 'failed to update ticket' })
    }
  })

  return router
}
