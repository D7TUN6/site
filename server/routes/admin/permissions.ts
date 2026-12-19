import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { requireAdmin } from '../../middleware/require-auth.js'
import { hashPassword } from '../../lib/password.js'
import {
  SECTION_NAMES,
  grantSection,
  isSectionName,
  revokeSection,
  type SectionName,
} from '../../lib/grants.js'

function parseGrants(raw: unknown): SectionName[] | null {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) return null
  const out: SectionName[] = []
  for (const item of raw) {
    if (!isSectionName(item)) return null
    if (!out.includes(item)) out.push(item)
  }
  return out
}

function isValidEmail(value: string): boolean {
  if (!value || value.length > 320 || /\s/.test(value)) return false
  const at = value.indexOf('@')
  if (at <= 0 || at !== value.lastIndexOf('@')) return false
  const local = value.slice(0, at)
  const domain = value.slice(at + 1)
  if (!local || !domain || local.length > 64 || domain.length > 253) return false
  const labels = domain.split('.')
  if (labels.length < 2) return false
  return labels.every((label) => label.length > 0 && label.length <= 63 && !label.startsWith('-') && !label.endsWith('-'))
}

export function createPermissionsRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/', requireAdmin, (_req, res) => {
    const rows = db
      .prepare('SELECT id, email, email_verified, role, created_at FROM users ORDER BY email')
      .all() as Array<{ id: number; email: string; email_verified: number; role: string; created_at: number }>
    const grantRows = db
      .prepare('SELECT user_id, section FROM section_grants ORDER BY section')
      .all() as Array<{ user_id: number; section: string }>
    const grantsByUser = new Map<number, SectionName[]>()
    for (const row of grantRows) {
      if (!isSectionName(row.section)) continue
      const list = grantsByUser.get(row.user_id) ?? []
      list.push(row.section)
      grantsByUser.set(row.user_id, list)
    }
    const users = rows.map((row) => ({
      id: row.id,
      email: row.email,
      emailVerified: Boolean(row.email_verified),
      role: row.role,
      createdAt: row.created_at,
      grants: grantsByUser.get(row.id) ?? [],
    }))
    res.json({ ok: true, sections: SECTION_NAMES, users })
  })

  router.post('/grant', enforceSameOrigin, requireAdmin, (req, res) => {
    const userId = Number(req.body?.userId)
    const section = req.body?.section as SectionName
    if (!Number.isInteger(userId) || !isSectionName(section)) {
      return res.status(400).json({ error: 'userId and a valid section are required' })
    }
    const user = db.prepare('SELECT id FROM users WHERE id = ?').get(userId)
    if (!user) return res.status(404).json({ error: 'User not found' })
    const grantedBy = (req.user as { id?: number } | null | undefined)?.id ?? null
    grantSection(db, userId, section, grantedBy)
    return res.json({ ok: true })
  })

  router.post('/revoke', enforceSameOrigin, requireAdmin, (req, res) => {
    const userId = Number(req.body?.userId)
    const section = req.body?.section as SectionName
    if (!Number.isInteger(userId) || !isSectionName(section)) {
      return res.status(400).json({ error: 'userId and a valid section are required' })
    }
    revokeSection(db, userId, section)
    return res.json({ ok: true })
  })

  router.post('/users', enforceSameOrigin, requireAdmin, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = typeof req.body?.password === 'string' ? req.body.password : ''
    const grants = parseGrants(req.body?.grants)
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid email is required' })
    }
    if (password.length < 8 || password.length > 200) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' })
    }
    if (!grants) {
      return res.status(400).json({ error: 'grants must be an array of valid sections' })
    }
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined
    if (existing) {
      return res.status(409).json({ error: 'A user with this email already exists' })
    }
    const now = Date.now()
    const info = db
      .prepare(
        'INSERT INTO users (email, password_hash, email_verified, role, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?)',
      )
      .run(email, hashPassword(password), 'user', now, now)
    const userId = Number(info.lastInsertRowid)
    const grantedBy = (req.user as { id?: number } | null | undefined)?.id ?? null
    for (const section of grants) grantSection(db, userId, section, grantedBy)
    return res.json({ ok: true, user: { id: userId, email, grants } })
  })

  return router
}
