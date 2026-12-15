import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireAdmin } from '../../middleware/require-auth.js'
import { enforceSameOrigin } from '../../lib/request-origin.js'

export function createadminsubmissionsrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/', requireAdmin, (req, res) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      let rows: Array<Record<string, unknown>>
      if (status === 'pending' || status === 'approved' || status === 'rejected') {
        rows = db.prepare(
          "select s.id, s.user_id, s.artist_id, s.type, s.status, s.data, s.feedback, s.scheduled_at, s.created_at, u.email as user_email from submissions s left join users u on u.id = s.user_id where s.status = ? order by s.created_at desc"
        ).all(status) as Array<Record<string, unknown>>
      } else {
        rows = db.prepare(
          "select s.id, s.user_id, s.artist_id, s.type, s.status, s.data, s.feedback, s.scheduled_at, s.created_at, u.email as user_email from submissions s left join users u on u.id = s.user_id order by s.created_at desc"
        ).all() as Array<Record<string, unknown>>
      }

      const items = rows.map((r) => {
        let parsed: unknown
        try { parsed = JSON.parse(r.data as string) } catch { parsed = {} }
        return {
          id: r.id,
          userId: r.user_id,
          artistId: r.artist_id,
          type: r.type,
          status: r.status,
          data: parsed,
          feedback: r.feedback,
          scheduledAt: r.scheduled_at,
          createdAt: r.created_at,
          userEmail: r.user_email,
        }
      })

      return res.json({ ok: true, submissions: items })
    } catch (err) {
      console.error('admin submissions list failed', err)
      return res.status(500).json({ error: 'failed to list submissions' })
    }
  })

  router.put('/:id/review', requireAdmin, enforceSameOrigin, (req, res) => {
    try {
      const id = Number(req.params.id)
      if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' })

      const status = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : ''
      if (status !== 'approved' && status !== 'rejected') return res.status(400).json({ error: 'status must be approved or rejected' })

      const feedback = typeof req.body?.feedback === 'string' ? req.body.feedback.trim() : ''

      const row = db.prepare("select id, type, data, artist_id, scheduled_at from submissions where id = ?").get(id) as { id: number; type: string; data: string; artist_id: number | null; scheduled_at: number | null } | undefined
      if (!row) return res.status(404).json({ error: 'submission not found' })

      const now = Date.now()

      if (status === 'rejected') {
        db.prepare("update submissions set status = 'rejected', feedback = ? where id = ?").run(feedback, id)
        return res.json({ ok: true, status: 'rejected' })
      }

      let payload: Record<string, unknown>
      try { payload = JSON.parse(row.data) } catch { return res.status(400).json({ error: 'invalid submission data' }) }

      const istoday = row.scheduled_at === null || row.scheduled_at <= now

      switch (row.type) {
        case 'artist_registration': {
          const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : ''
          const slug = typeof payload.slug === 'string' && payload.slug.trim() ? payload.slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') : ''
          if (!name || !slug) return res.status(400).json({ error: 'invalid artist data' })
          if (istoday) {
            db.prepare("insert into artists (user_id, name, slug, bio, avatar_url, status, created_at) values (?, ?, ?, ?, ?, 'approved', ?)").run(
              (payload.userId as number) || null, name, slug, String(payload.bio || ''), String(payload.avatarUrl || ''), now
            )
          }
          break
        }
        case 'release': {
          if (istoday) createrelease(db, row.id, payload)
          break
        }
        case 'media_photo': {
          if (istoday) createphoto(db, row.id, payload)
          break
        }
        case 'media_video': {
          if (istoday) createvideo(db, row.id, payload)
          break
        }
        case 'shop_product': {
          if (istoday) createshopproduct(db, row.id, payload)
          break
        }
      }

      db.prepare("update submissions set status = 'approved', feedback = ? where id = ?").run(feedback, id)

      return res.json({ ok: true, status: 'approved', scheduled: !istoday })
    } catch (err) {
      console.error('admin submissions review failed', err)
      return res.status(500).json({ error: 'failed to review submission' })
    }
  })

  return router
}

export function publishscheduledsubmissions(db: DatabaseSync) {
  const now = Date.now()
  const rows = db.prepare(
    "select id, type, data, artist_id from submissions where status = 'approved' and scheduled_at is not null and scheduled_at <= ?"
  ).all(now) as Array<{ id: number; type: string; data: string; artist_id: number | null }>

  for (const row of rows) {
    try {
      let payload: Record<string, unknown>
      try { payload = JSON.parse(row.data) } catch { continue }

      switch (row.type) {
        case 'artist_registration': {
          const artistid = row.artist_id
          if (artistid) {
            db.prepare("update artists set status = 'approved' where id = ?").run(artistid)
          } else {
            const p = payload
            db.prepare("insert into artists (user_id, name, slug, bio, avatar_url, status, created_at) values (?, ?, ?, ?, ?, 'approved', ?)").run(
              (p.userId as number) || null, String(p.name || ''), String(p.slug || ''),
              String(p.bio || ''), String(p.avatarUrl || ''), Date.now()
            )
          }
          break
        }
        case 'release': createrelease(db, row.id, payload); break
        case 'media_photo': createphoto(db, row.id, payload); break
        case 'media_video': createvideo(db, row.id, payload); break
        case 'shop_product': createshopproduct(db, row.id, payload); break
      }
    } catch (err) {
      console.error('scheduled publish failed for submission', row.id, err)
    }
  }
}

function createrelease(db: DatabaseSync, submissionid: number, data: Record<string, unknown>) {
  const now = Date.now()
  const artistid = typeof data.artistid === 'number' ? data.artistid : null
  if (!artistid) return
  const slug = String(data.slug || '')
  if (!slug) return
  db.prepare(
    "insert into releases (artist_id, slug, album_name, release_date, release_type, hidden, genre_en, genre_ru, notes, created_at, updated_at) values (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)"
  ).run(
    artistid, slug, String(data.albumname || slug), String(data.releasedate || ''),
    String(data.releasetype || ''), String(data.genreen || ''), String(data.genreru || ''),
    String(data.notes || ''), now, now
  )
}

function createphoto(db: DatabaseSync, submissionid: number, data: Record<string, unknown>) {
  const now = Date.now()
  const artistid = typeof data.artistid === 'number' ? data.artistid : null
  if (!artistid) return
  const slug = String(data.slug || '')
  if (!slug) return
  db.prepare(
    "insert into photos (artist_id, slug, title, date, tags, cover, images, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    artistid, slug, String(data.title || slug), String(data.date || ''),
    JSON.stringify(Array.isArray(data.tags) ? data.tags : []),
    String(data.cover || ''), JSON.stringify(Array.isArray(data.images) ? data.images : []), now, now
  )
}

function createvideo(db: DatabaseSync, submissionid: number, data: Record<string, unknown>) {
  const now = Date.now()
  const artistid = typeof data.artistid === 'number' ? data.artistid : null
  if (!artistid) return
  const slug = String(data.slug || '')
  if (!slug) return
  db.prepare(
    "insert into videos (artist_id, slug, title, date, duration, thumbnail, description, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    artistid, slug, String(data.title || slug), String(data.date || ''),
    typeof data.duration === 'number' ? data.duration : null,
    String(data.thumbnail || ''), String(data.description || ''), now, now
  )
}

function createshopproduct(db: DatabaseSync, submissionid: number, data: Record<string, unknown>) {
  const now = Date.now()
  const artistid = typeof data.artistid === 'number' ? data.artistid : null
  if (!artistid) return
  const slug = String(data.slug || '')
  if (!slug) return
  db.prepare(
    "insert into products (artist_id, slug, title, category, price, status, quantity, description_en, description_ru, images, cover_image, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).run(
    artistid, slug, String(data.title || slug), String(data.category || ''),
    typeof data.price === 'number' ? Math.floor(data.price) : 0,
    String(data.status || 'available'),
    typeof data.quantity === 'number' && Number.isFinite(data.quantity) ? Math.max(0, Math.floor(data.quantity)) : 0,
    String(data.descriptionen || ''), String(data.descriptionru || ''),
    JSON.stringify(Array.isArray(data.images) ? data.images : []),
    String(data.coverimage || ''), now, now
  )
}
