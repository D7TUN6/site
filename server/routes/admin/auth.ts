import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { getOptionalEnv, requireEnv } from '../../lib/config.js'
import { getCookie } from '../../lib/cookies.js'
import { verifyPassword } from '../../lib/password.js'
import {
  ADMIN_SESSION_COOKIE,
  USER_SESSION_COOKIE,
  clearAdminSessionCookie,
  clearUserSessionCookie,
  createAdminSession,
  createUserSession,
  revokeAdminSession,
  revokeUserSession,
  setAdminSessionCookie,
  setUserSessionCookie,
} from '../../lib/sessions.js'
import { SECTION_NAMES, sectionsForUser } from '../../lib/grants.js'
import { checkLoginRateLimit, normalizeEmail, safeEqual } from './shared.js'

export function createAdminAuthRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/me', (req, res) => {
    const user = req.user as { id: number; email: string } | null
    const isAdmin = Boolean(req.isAdmin)
    const sections = isAdmin ? SECTION_NAMES : user ? sectionsForUser(db, user.id) : []
    const email = isAdmin ? normalizeEmail(requireEnv('ADMIN_EMAIL')) : (user?.email ?? null)
    return res.status(200).json({ ok: true, isAdmin, email, sections })
  })

  router.post('/logout', enforceSameOrigin, (req, res) => {
    const adminToken = getCookie(req, ADMIN_SESSION_COOKIE)
    if (adminToken) revokeAdminSession(db, adminToken)
    clearAdminSessionCookie(res)
    if (req.user) {
      const userToken = getCookie(req, USER_SESSION_COOKIE)
      if (userToken) revokeUserSession(db, userToken)
      clearUserSessionCookie(res)
    }
    return res.status(200).json({ ok: true })
  })

  router.post('/login', enforceSameOrigin, (req, res) => {
    try {
      const ip = req.ip || 'unknown'
      if (!checkLoginRateLimit(`admin-login:${ip}`)) return res.status(429).json({ error: 'Too many requests' })
      const email = normalizeEmail(req.body?.email)
      const password = typeof req.body?.password === 'string' ? req.body.password : ''
      const adminEmail = normalizeEmail(requireEnv('ADMIN_EMAIL'))
      const adminPassword = requireEnv('ADMIN_PASSWORD')
      if (!email || !password) return res.status(400).json({ error: 'Invalid credentials' })
      if (safeEqual(email, adminEmail) && safeEqual(password, adminPassword)) {
        const session = createAdminSession(db, { ip: req.ip, userAgent: String(req.get('user-agent') || '') })
        setAdminSessionCookie(res, session.token)
        return res.status(200).json({ ok: true, isAdmin: true, sections: SECTION_NAMES })
      }
      const row = db
        .prepare('SELECT id, email, password_hash FROM users WHERE email = ? LIMIT 1')
        .get(email) as { id: number; email: string; password_hash: string } | undefined
      if (!row || !verifyPassword(password, row.password_hash)) {
        return res.status(401).json({ error: 'Invalid credentials' })
      }
      const sections = sectionsForUser(db, row.id)
      if (sections.length === 0) return res.status(401).json({ error: 'Invalid credentials' })
      const session = createUserSession(db, { userId: row.id, ip: req.ip, userAgent: String(req.get('user-agent') || '') })
      setUserSessionCookie(res, session.token)
      return res.status(200).json({ ok: true, isAdmin: false, sections })
    } catch (err) {
      console.debug('login handler error:', err)
      return res.status(500).json({ error: String(err) })
    }
  })

  return router
}
