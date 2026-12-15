import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { requireUser } from '../middleware/require-auth.js'

export function createartistrouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/', (req, res) => {
    try {
      const rows = db.prepare(
        "select id, name, slug, avatar_url, bio, verified from artists where status = 'approved' order by name asc"
      ).all() as Array<{ id: number; name: string; slug: string; avatar_url: string; bio: string; verified: number }>
      return res.json({ ok: true, artists: rows })
    } catch (err) {
      console.error('artists list failed', err)
      return res.status(500).json({ error: 'failed to list artists' })
    }
  })

  router.get('/autocomplete', (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
      if (!q || q.length < 2) return res.json({ ok: true, artists: [] })
      const pattern = `%${q}%`
      const rows = db.prepare(
        "select id, name, slug, avatar_url, verified from artists where status = 'approved' and (name like ? or slug like ?) limit 20"
      ).all(pattern, pattern) as Array<{ id: number; name: string; slug: string; avatar_url: string; verified: number }>
      return res.json({ ok: true, artists: rows })
    } catch (err) {
      console.error('artists autocomplete failed', err)
      return res.status(500).json({ error: 'search failed' })
    }
  })

  router.get('/me', requireUser, (req, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'unauthorized' })
      const row = db.prepare(
        "select id, name, slug, bio, avatar_url, status, verified from artists where user_id = ?"
      ).get(req.user.id) as { id: number; name: string; slug: string; bio: string; avatar_url: string; status: string; verified: number } | undefined
      if (!row) return res.json({ ok: true, artist: null })
      return res.json({ ok: true, artist: row })
    } catch (err) {
      console.error('artists me failed', err)
      return res.status(500).json({ error: 'failed to get artist' })
    }
  })

  router.get('/:slg', (req, res) => {
    try {
      const row = db.prepare(
        "select id, name, slug, bio, avatar_url, status, verified from artists where slug = ? and status = 'approved'"
      ).get(req.params.slg) as { id: number; name: string; slug: string; bio: string; avatar_url: string; status: string; verified: number } | undefined
      if (!row) return res.status(404).json({ error: 'not found' })
      return res.json({ ok: true, artist: row })
    } catch (err) {
      console.error('artists get failed', err)
      return res.status(500).json({ error: 'failed to get artist' })
    }
  })

  return router
}
