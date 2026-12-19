import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireUser } from '../middleware/require-auth.js'

export function createsupportrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  const CATEGORIES = ['technical', 'billing', 'content', 'account', 'feature', 'other'] as const

  // submit a support ticket
  router.post('/', requireUser, (req, res) => {
    try {
      const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : ''
      const message = typeof req.body?.message === 'string' ? req.body.message.trim() : ''
      const requestedCategory = typeof req.body?.category === 'string' ? req.body.category.trim() : ''
      const category = CATEGORIES.find((c) => c === requestedCategory) ?? 'other'
      if (!subject || !message) return res.status(400).json({ error: 'subject and message are required' })
      if (subject.length > 200) return res.status(400).json({ error: 'subject too long (max 200)' })
      if (message.length > 5000) return res.status(400).json({ error: 'message too long (max 5000)' })
      if (!req.user) return res.status(401).json({ error: 'unauthorized' })

      const now = Date.now()
      const result = db.prepare(
        "insert into support_tickets (user_id, subject, message, category, status, created_at, updated_at) values (?, ?, ?, ?, 'open', ?, ?)"
      ).run(req.user.id, subject, message, category, now, now)

      return res.json({ ok: true, id: Number(result.lastInsertRowid) })
    } catch (err) {
      console.error('support ticket create failed', err)
      return res.status(500).json({ error: 'failed to create ticket' })
    }
  })

  // list current user's tickets
  router.get('/', requireUser, (req, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' })
      const rows = db.prepare(
        "select id, user_id, subject, message, category, status, admin_notes, created_at, updated_at from support_tickets where user_id = ? order by created_at desc"
      ).all(req.user.id) as Array<{ id: number; user_id: number; subject: string; message: string; category: string; status: string; admin_notes: string; created_at: number; updated_at: number }>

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
      }))

      return res.json({ ok: true, tickets })
    } catch (err) {
      console.error('support tickets list failed', err)
      return res.status(500).json({ error: 'failed to list tickets' })
    }
  })

  // get single ticket
  router.get('/:id', requireUser, (req, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' })
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const row = db.prepare(
        "select id, user_id, subject, message, category, status, admin_notes, created_at, updated_at from support_tickets where id = ? and user_id = ?"
      ).get(id, req.user.id) as { id: number; user_id: number; subject: string; message: string; category: string; status: string; admin_notes: string; created_at: number; updated_at: number } | undefined

      if (!row) return res.status(404).json({ error: 'ticket not found' })

      return res.json({
        ok: true,
        ticket: {
          id: row.id,
          userId: row.user_id,
          subject: row.subject,
          message: row.message,
          category: row.category,
          status: row.status,
          adminNotes: row.admin_notes,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      })
    } catch (err) {
      console.error('support ticket get failed', err)
      return res.status(500).json({ error: 'failed to get ticket' })
    }
  })

  return router
}
