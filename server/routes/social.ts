import { randomUUID } from 'node:crypto'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { exists } from '../lib/media-convert.js'

const MUSIC_ROOT = path.resolve(process.cwd(), 'public', 'media', 'music')
const MANIFEST_PATH = path.resolve(process.cwd(), 'src', 'generated', 'release-manifest.json')

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/--+/g, '-')
}

async function findAlbumDir(slug: string): Promise<string | null> {
  // Try manifest first
  try {
    const raw = await readFile(MANIFEST_PATH, 'utf8')
    const parsed = JSON.parse(raw) as { releases?: Array<{ slug: string; sourceDirName?: string }> }
    const release = parsed.releases?.find((r) => r.slug === slug)
    if (release) return release.sourceDirName ?? release.slug
  } catch { /* fall through */ }
  // Fallback: scan music directory
  try {
    const entries = await readdir(MUSIC_ROOT)
    for (const entry of entries) {
      if (slugify(entry) === slug) return entry
    }
  } catch { /* ignore */ }
  return null
}

export function createSocialRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  async function socialMetricsHidden(slug: string): Promise<boolean> {
    const albumDir = await findAlbumDir(slug)
    if (!albumDir) return false
    const dir = path.join(MUSIC_ROOT, albumDir)
    const filePath = path.join(dir, '.social-metrics-hidden')
    if (!(await exists(filePath))) return false
    const content = await readFile(filePath, 'utf8').catch(() => 'false')
    return content.trim() === 'true'
  }

  /* ─── Toggle like ─── */
  router.post('/likes/toggle', async (req, res) => {
    try {
      const { targetType, targetSlug, trackIndex } = req.body || {}
      if (!targetType || !['album', 'track'].includes(targetType)) return res.status(400).json({ error: 'Invalid targetType' })
      if (!targetSlug || typeof targetSlug !== 'string') return res.status(400).json({ error: 'Invalid targetSlug' })
      const tIdx = targetType === 'track' ? (typeof trackIndex === 'number' ? trackIndex : null) : null
      if (targetType === 'track' && tIdx === null) return res.status(400).json({ error: 'trackIndex required for track likes' })

      const user = req.user as { id: number } | null
      let userId: number | null = null
      let sessionId = ''

      if (user) {
        userId = user.id
        let existing: { id: number } | undefined
        if (tIdx === null) {
          existing = db.prepare('SELECT id FROM likes WHERE user_id = ? AND target_type = ? AND target_slug = ? AND track_index IS NULL LIMIT 1').get(
            userId, targetType, targetSlug
          ) as { id: number } | undefined
        } else {
          existing = db.prepare('SELECT id FROM likes WHERE user_id = ? AND target_type = ? AND target_slug = ? AND track_index = ? LIMIT 1').get(
            userId, targetType, targetSlug, tIdx
          ) as { id: number } | undefined
        }

        if (existing) {
          db.prepare('DELETE FROM likes WHERE id = ?').run(existing.id)
          return res.json({ liked: false })
        }

        db.prepare('INSERT INTO likes (user_id, session_id, target_type, target_slug, track_index, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          userId, '', targetType, targetSlug, tIdx, Date.now()
        )
        return res.json({ liked: true })
      }

      // Anonymous
      sessionId = req.cookies?.likes_sid as string
      if (!sessionId) {
        sessionId = randomUUID()
        res.cookie('likes_sid', sessionId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 24 * 60 * 60 * 1000 })
      }

      // Use separate queries for null vs non-null track_index to avoid SQL ambiguity
      let existing: { id: number } | undefined
      if (tIdx === null) {
        existing = db.prepare('SELECT id FROM likes WHERE session_id = ? AND user_id IS NULL AND target_type = ? AND target_slug = ? AND track_index IS NULL LIMIT 1').get(
          sessionId, targetType, targetSlug
        ) as { id: number } | undefined
      } else {
        existing = db.prepare('SELECT id FROM likes WHERE session_id = ? AND user_id IS NULL AND target_type = ? AND target_slug = ? AND track_index = ? LIMIT 1').get(
          sessionId, targetType, targetSlug, tIdx
        ) as { id: number } | undefined
      }

      if (existing) {
        db.prepare('DELETE FROM likes WHERE id = ?').run(existing.id)
        return res.json({ liked: false })
      }

      db.prepare('INSERT INTO likes (user_id, session_id, target_type, target_slug, track_index, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        null, sessionId, targetType, targetSlug, tIdx, Date.now()
      )
      return res.json({ liked: true })
    } catch (err) {
      console.error('like toggle failed', err)
      return res.status(500).json({ error: 'Like toggle failed' })
    }
  })

  /* ─── Get likes for a release (public) ─── */
  router.get('/likes/:slug', async (req, res) => {
    try {
      const slug = req.params.slug
      if (!slug) return res.status(400).json({ error: 'Invalid slug' })

      const hidden = await socialMetricsHidden(slug)

      const albumLikes = db.prepare('SELECT COUNT(*) as count FROM likes WHERE target_slug = ? AND target_type = ? AND track_index IS NULL').get(slug, 'album') as { count: number }
      const trackRows = db.prepare('SELECT track_index, COUNT(*) as count FROM likes WHERE target_slug = ? AND target_type = ? AND track_index IS NOT NULL GROUP BY track_index').all(slug, 'track') as Array<{ track_index: number; count: number }>
      const trackLikes: Record<number, number> = {}
      for (const row of trackRows) trackLikes[row.track_index] = row.count

      const user = req.user as { id: number } | null
      let userAlbumLiked = false
      const userTrackLiked: number[] = []

      if (user) {
        const alb = db.prepare('SELECT id FROM likes WHERE user_id = ? AND target_slug = ? AND target_type = ? AND track_index IS NULL LIMIT 1').get(user.id, slug, 'album') as { id: number } | undefined
        userAlbumLiked = !!alb
        const tks = db.prepare('SELECT track_index FROM likes WHERE user_id = ? AND target_slug = ? AND target_type = ? AND track_index IS NOT NULL').all(user.id, slug, 'track') as Array<{ track_index: number }>
        for (const r of tks) userTrackLiked.push(r.track_index)
      } else {
        const sessionId = req.cookies?.likes_sid as string
        if (sessionId) {
          const alb = db.prepare('SELECT id FROM likes WHERE session_id = ? AND user_id IS NULL AND target_slug = ? AND target_type = ? AND track_index IS NULL LIMIT 1').get(sessionId, slug, 'album') as { id: number } | undefined
          userAlbumLiked = !!alb
          const tks = db.prepare('SELECT track_index FROM likes WHERE session_id = ? AND user_id IS NULL AND target_slug = ? AND target_type = ? AND track_index IS NOT NULL').all(sessionId, slug, 'track') as Array<{ track_index: number }>
          for (const r of tks) userTrackLiked.push(r.track_index)
        }
      }

      return res.json({ ok: true, hidden, albumLikes: albumLikes.count, trackLikes, userAlbumLiked, userTrackLiked })
    } catch (err) {
      console.error('get likes failed', err)
      return res.status(500).json({ error: 'Failed to get likes' })
    }
  })

  /* ─── Record a play ─── */
  router.post('/plays', async (req, res) => {
    try {
      const { releaseSlug, trackIndex, category } = req.body || {}
      if (!releaseSlug || typeof releaseSlug !== 'string') return res.status(400).json({ error: 'Invalid releaseSlug' })
      if (typeof trackIndex !== 'number') return res.status(400).json({ error: 'Invalid trackIndex' })
      if (!['skip', 'partial', 'full'].includes(category)) return res.status(400).json({ error: 'Invalid category' })

      const user = req.user as { id: number } | null
      let userId: number | null = null
      let sessionId = ''
      if (user) {
        userId = user.id
      } else {
        sessionId = req.cookies?.likes_sid as string
        if (!sessionId) {
          sessionId = randomUUID()
          res.cookie('likes_sid', sessionId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 24 * 60 * 60 * 1000 })
        }
      }

      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || ''

      db.prepare('INSERT INTO plays (release_slug, track_index, category, user_id, session_id, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        releaseSlug, trackIndex, category, userId, sessionId, ip, Date.now()
      )

      return res.json({ ok: true })
    } catch (err) {
      console.error('record play failed', err)
      return res.status(500).json({ error: 'Failed to record play' })
    }
  })

  /* ─── Get public metrics for a release ─── */
  router.get('/metrics/:slug', async (req, res) => {
    try {
      const slug = req.params.slug
      if (!slug) return res.status(400).json({ error: 'Invalid slug' })

      const hidden = await socialMetricsHidden(slug)

      const totalPlays = db.prepare('SELECT category, COUNT(*) as count FROM plays WHERE release_slug = ? GROUP BY category').all(slug) as Array<{ category: string; count: number }>
      const plays: Record<string, number> = { skip: 0, partial: 0, full: 0 }
      for (const row of totalPlays) plays[row.category] = row.count

      const trackPlays = db.prepare('SELECT track_index, category, COUNT(*) as count FROM plays WHERE release_slug = ? GROUP BY track_index, category').all(slug) as Array<{ track_index: number; category: string; count: number }>

      const albumLikes = db.prepare('SELECT COUNT(*) as count FROM likes WHERE target_slug = ? AND target_type = ? AND track_index IS NULL').get(slug, 'album') as { count: number }
      const trackLikesRows = db.prepare('SELECT track_index, COUNT(*) as count FROM likes WHERE target_slug = ? AND target_type = ? AND track_index IS NOT NULL GROUP BY track_index').all(slug, 'track') as Array<{ track_index: number; count: number }>
      const trackLikes: Record<number, number> = {}
      for (const row of trackLikesRows) trackLikes[row.track_index] = row.count

      return res.json({
        ok: true, hidden,
        plays: { total: Object.values(plays).reduce((a, b) => a + b, 0), ...plays },
        trackPlays, albumLikes: albumLikes.count, trackLikes,
      })
    } catch (err) {
      console.error('get metrics failed', err)
      return res.status(500).json({ error: 'Failed to get metrics' })
    }
  })

  /* ─── Analytics: plays (admin only) ─── */
  router.get('/analytics/plays', async (req, res) => {
    try {
      if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

      const range = (req.query.range as string) || 'all'
      const slug = req.query.slug as string | undefined
      const sortBy = (req.query.sortBy as string) || 'created_at'
      const sortOrder = (req.query.sortOrder as string) || 'desc'
      const search = req.query.search as string | undefined
      const offset = Math.max(0, parseInt(req.query.offset as string) || 0)
      const limit = Math.min(Math.max(1, parseInt(req.query.limit as string) || 100), 500)

      let rangeFrom = 0
      const now = Date.now()
      if (range === 'day') rangeFrom = now - 24 * 60 * 60 * 1000
      else if (range === 'week') rangeFrom = now - 7 * 24 * 60 * 60 * 1000
      else if (range === 'month') rangeFrom = now - 30 * 24 * 60 * 60 * 1000
      else if (range === 'quarter') rangeFrom = now - 90 * 24 * 60 * 60 * 1000
      else if (range === 'year') rangeFrom = now - 365 * 24 * 60 * 60 * 1000

      const conditions: string[] = []
      const params: (string | number)[] = []

      if (rangeFrom > 0) { conditions.push('p.created_at >= ?'); params.push(rangeFrom) }
      if (slug) { conditions.push('p.release_slug = ?'); params.push(slug) }
      if (search) { conditions.push('p.release_slug LIKE ?'); params.push(`%${search}%`) }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

      const allowedSorts: Record<string, string> = { created_at: 'p.created_at', track_index: 'p.track_index', category: 'p.category', release_slug: 'p.release_slug' }
      const orderCol = allowedSorts[sortBy] || 'p.created_at'
      const order = sortOrder === 'asc' ? 'ASC' : 'DESC'

      const countRow = db.prepare(`SELECT COUNT(*) as count FROM plays p ${where}`).get(...params) as { count: number }
      const rows = db.prepare(`SELECT p.* FROM plays p ${where} ORDER BY ${orderCol} ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset)

      const summary = db.prepare(`
        SELECT p.release_slug, COUNT(*) as total_plays,
               SUM(CASE WHEN p.category = 'full' THEN 1 ELSE 0 END) as full_plays,
               SUM(CASE WHEN p.category = 'partial' THEN 1 ELSE 0 END) as partial_plays,
               SUM(CASE WHEN p.category = 'skip' THEN 1 ELSE 0 END) as skip_plays,
               COUNT(DISTINCT p.track_index) as tracks_played
        FROM plays p ${where} GROUP BY p.release_slug ORDER BY total_plays DESC
      `).all(...params)

      return res.json({ ok: true, rows, summary, total: countRow.count })
    } catch (err) {
      console.error('analytics plays failed', err)
      return res.status(500).json({ error: 'Failed to get analytics' })
    }
  })

  /* ─── Analytics: likes (admin only) ─── */
  router.get('/analytics/likes', async (req, res) => {
    try {
      if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

      const range = (req.query.range as string) || 'all'
      const slug = req.query.slug as string | undefined
      const sortBy = (req.query.sortBy as string) || 'created_at'
      const sortOrder = (req.query.sortOrder as string) || 'desc'
      const search = req.query.search as string | undefined
      const offset = Math.max(0, parseInt(req.query.offset as string) || 0)
      const limit = Math.min(Math.max(1, parseInt(req.query.limit as string) || 100), 500)

      let rangeFrom = 0
      const now = Date.now()
      if (range === 'day') rangeFrom = now - 24 * 60 * 60 * 1000
      else if (range === 'week') rangeFrom = now - 7 * 24 * 60 * 60 * 1000
      else if (range === 'month') rangeFrom = now - 30 * 24 * 60 * 60 * 1000
      else if (range === 'quarter') rangeFrom = now - 90 * 24 * 60 * 60 * 1000
      else if (range === 'year') rangeFrom = now - 365 * 24 * 60 * 60 * 1000

      const conditions: string[] = []
      const params: (string | number)[] = []

      if (rangeFrom > 0) { conditions.push('l.created_at >= ?'); params.push(rangeFrom) }
      if (slug) { conditions.push('l.target_slug = ?'); params.push(slug) }
      if (search) { conditions.push('l.target_slug LIKE ?'); params.push(`%${search}%`) }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

      const allowedSorts: Record<string, string> = { created_at: 'l.created_at', target_slug: 'l.target_slug', target_type: 'l.target_type' }
      const orderCol = allowedSorts[sortBy] || 'l.created_at'
      const order = sortOrder === 'asc' ? 'ASC' : 'DESC'

      const countRow = db.prepare(`SELECT COUNT(*) as count FROM likes l ${where}`).get(...params) as { count: number }
      const rows = db.prepare(`SELECT l.* FROM likes l ${where} ORDER BY ${orderCol} ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset)

      const summary = db.prepare(`
        SELECT l.target_slug, COUNT(*) as total_likes,
               SUM(CASE WHEN l.target_type = 'album' THEN 1 ELSE 0 END) as album_likes,
               SUM(CASE WHEN l.target_type = 'track' THEN 1 ELSE 0 END) as track_likes
        FROM likes l ${where} GROUP BY l.target_slug ORDER BY total_likes DESC
      `).all(...params)

      return res.json({ ok: true, rows, summary, total: countRow.count })
    } catch (err) {
      console.error('analytics likes failed', err)
      return res.status(500).json({ error: 'Failed to get analytics' })
    }
  })

  /* ─── Record a video view ─── */
  router.post('/video-views', async (req, res) => {
    try {
      const { videoSlug, durationWatched, completed } = req.body || {}
      if (!videoSlug || typeof videoSlug !== 'string') return res.status(400).json({ error: 'Invalid videoSlug' })

      const user = req.user as { id: number } | null
      let userId: number | null = null
      let sessionId = ''
      if (user) {
        userId = user.id
      } else {
        sessionId = req.cookies?.likes_sid as string
        if (!sessionId) {
          sessionId = randomUUID()
          res.cookie('likes_sid', sessionId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 24 * 60 * 60 * 1000 })
        }
      }

      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress || ''

      db.prepare('INSERT INTO video_views (video_slug, user_id, session_id, ip, duration_watched, completed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        videoSlug, userId, sessionId, ip, typeof durationWatched === 'number' ? durationWatched : 0, completed === true ? 1 : 0, Date.now()
      )

      const total = db.prepare('SELECT COUNT(*) as count FROM video_views WHERE video_slug = ?').get(videoSlug) as { count: number }
      return res.json({ ok: true, totalViews: total.count })
    } catch (err) {
      console.error('record video view failed', err)
      return res.status(500).json({ error: 'Failed to record video view' })
    }
  })

  /* ─── Get video stats (public) ─── */
  router.get('/video-stats/:slug', async (req, res) => {
    try {
      const slug = req.params.slug
      if (!slug) return res.status(400).json({ error: 'Invalid slug' })

      const totalViewRows = db.prepare('SELECT COUNT(*) as count FROM video_views WHERE video_slug = ?').get(slug) as { count: number }
      const totalViews = totalViewRows.count

      const likesCount = db.prepare('SELECT COUNT(*) as count FROM likes WHERE target_slug = ? AND target_type = ?').get(slug, 'video') as { count: number }

      const user = req.user as { id: number } | null
      let userLiked = false
      if (user) {
        const liked = db.prepare('SELECT id FROM likes WHERE user_id = ? AND target_slug = ? AND target_type = ?').get(user.id, slug, 'video') as { id: number } | undefined
        userLiked = !!liked
      } else {
        const sessionId = req.cookies?.likes_sid as string
        if (sessionId) {
          const liked = db.prepare('SELECT id FROM likes WHERE session_id = ? AND user_id IS NULL AND target_slug = ? AND target_type = ?').get(sessionId, slug, 'video') as { id: number } | undefined
          userLiked = !!liked
        }
      }

      return res.json({ ok: true, totalViews, totalLikes: likesCount.count, userLiked })
    } catch (err) {
      console.error('get video stats failed', err)
      return res.status(500).json({ error: 'Failed to get video stats' })
    }
  })

  /* ─── Toggle video like ─── */
  router.post('/video-likes/toggle', async (req, res) => {
    try {
      const { targetSlug } = req.body || {}
      if (!targetSlug || typeof targetSlug !== 'string') return res.status(400).json({ error: 'Invalid targetSlug' })

      const user = req.user as { id: number } | null
      let userId: number | null = null
      let sessionId = ''

      if (user) {
        userId = user.id
        const existing = db.prepare('SELECT id FROM likes WHERE user_id = ? AND target_type = ? AND target_slug = ? AND track_index IS NULL LIMIT 1').get(
          userId, 'video', targetSlug
        ) as { id: number } | undefined
        if (existing) {
          db.prepare('DELETE FROM likes WHERE id = ?').run(existing.id)
          return res.json({ liked: false })
        }
        db.prepare('INSERT INTO likes (user_id, session_id, target_type, target_slug, track_index, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
          userId, '', 'video', targetSlug, null, Date.now()
        )
        return res.json({ liked: true })
      }

      sessionId = req.cookies?.likes_sid as string
      if (!sessionId) {
        sessionId = randomUUID()
        res.cookie('likes_sid', sessionId, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 365 * 24 * 60 * 60 * 1000 })
      }

      const existing = db.prepare('SELECT id FROM likes WHERE session_id = ? AND user_id IS NULL AND target_type = ? AND target_slug = ? AND track_index IS NULL LIMIT 1').get(
        sessionId, 'video', targetSlug
      ) as { id: number } | undefined
      if (existing) {
        db.prepare('DELETE FROM likes WHERE id = ?').run(existing.id)
        return res.json({ liked: false })
      }
      db.prepare('INSERT INTO likes (user_id, session_id, target_type, target_slug, track_index, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        null, sessionId, 'video', targetSlug, null, Date.now()
      )
      return res.json({ liked: true })
    } catch (err) {
      console.error('video like toggle failed', err)
      return res.status(500).json({ error: 'Video like toggle failed' })
    }
  })

  /* ─── Video analytics (admin only) ─── */
  router.get('/analytics/video-views', async (req, res) => {
    try {
      if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

      const range = (req.query.range as string) || 'all'
      const slug = req.query.slug as string | undefined
      const offset = Math.max(0, parseInt(req.query.offset as string) || 0)
      const limit = Math.min(Math.max(1, parseInt(req.query.limit as string) || 100), 500)

      let rangeFrom = 0
      const now = Date.now()
      if (range === 'day') rangeFrom = now - 24 * 60 * 60 * 1000
      else if (range === 'week') rangeFrom = now - 7 * 24 * 60 * 60 * 1000
      else if (range === 'month') rangeFrom = now - 30 * 24 * 60 * 60 * 1000
      else if (range === 'quarter') rangeFrom = now - 90 * 24 * 60 * 60 * 1000
      else if (range === 'year') rangeFrom = now - 365 * 24 * 60 * 60 * 1000

      const conditions: string[] = []
      const params: (string | number)[] = []
      if (rangeFrom > 0) { conditions.push('v.created_at >= ?'); params.push(rangeFrom) }
      if (slug) { conditions.push('v.video_slug = ?'); params.push(slug) }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''

      const countRow = db.prepare(`SELECT COUNT(*) as count FROM video_views v ${where}`).get(...params) as { count: number }
      const rows = db.prepare(`SELECT v.* FROM video_views v ${where} ORDER BY v.created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset)

      const summary = db.prepare(`
        SELECT v.video_slug, COUNT(*) as total_views,
               SUM(v.completed) as completed_views,
               AVG(v.duration_watched) as avg_duration
        FROM video_views v ${where} GROUP BY v.video_slug ORDER BY total_views DESC
      `).all(...params)

      // Video likes summary
      const likesParams: (string | number)[] = []
      if (slug) likesParams.push(slug)
      const likesSummary = db.prepare(`
        SELECT l.target_slug, COUNT(*) as total_likes
        FROM likes l WHERE l.target_type = 'video' ${slug ? 'AND l.target_slug = ?' : ''}
        GROUP BY l.target_slug ORDER BY total_likes DESC
      `).all(...likesParams)

      return res.json({ ok: true, rows, summary, likesSummary, total: countRow.count })
    } catch (err) {
      console.error('video analytics failed', err)
      return res.status(500).json({ error: 'Failed to get video analytics' })
    }
  })

  /* ─── Toggle social metrics visibility (admin) ─── */
  router.patch('/admin/metrics/:slug', async (req, res) => {
    try {
      if (!req.isAdmin) return res.status(403).json({ error: 'Forbidden' })

      const slug = req.params.slug
      if (!slug) return res.status(400).json({ error: 'Invalid slug' })

      const hidden = req.body?.hidden === true
      const albumDir = await findAlbumDir(slug)
      if (!albumDir) return res.status(404).json({ error: 'Release not found' })
      const filePath = path.join(MUSIC_ROOT, albumDir, '.social-metrics-hidden')
      await writeFile(filePath, hidden ? 'true' : 'false', 'utf8')

      return res.json({ ok: true, hidden })
    } catch (err) {
      console.error('toggle social metrics failed', err)
      return res.status(500).json({ error: 'Failed to toggle social metrics' })
    }
  })

  return router
}
