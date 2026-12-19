import type { DatabaseSync } from 'node:sqlite'
import type { RequestHandler } from 'express'

export type SectionName = 'analogue' | 'exethyl'

export const SECTION_NAMES: SectionName[] = ['analogue', 'exethyl']

export function isSectionName(value: unknown): value is SectionName {
  return value === 'analogue' || value === 'exethyl'
}

export function initGrantsDb(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS section_grants (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      section TEXT NOT NULL,
      granted_by INTEGER,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, section)
    );
  `)
}

export function hasSectionGrant(db: DatabaseSync, userId: number, section: SectionName): boolean {
  const row = db
    .prepare('SELECT 1 FROM section_grants WHERE user_id = ? AND section = ?')
    .get(userId, section)
  return Boolean(row)
}

export function listSectionGrants(
  db: DatabaseSync,
): Array<{ userId: number; email: string; section: SectionName }> {
  const rows = db
    .prepare(
      `SELECT section_grants.user_id AS userId, users.email AS email, section_grants.section AS section
       FROM section_grants JOIN users ON users.id = section_grants.user_id
       ORDER BY users.email, section_grants.section`,
    )
    .all() as Array<{ userId: number; email: string; section: string }>
  return rows.filter((r): r is { userId: number; email: string; section: SectionName } =>
    isSectionName(r.section),
  )
}

export function grantSection(db: DatabaseSync, userId: number, section: SectionName, grantedBy: number | null): void {
  db.prepare(
    'INSERT INTO section_grants (user_id, section, granted_by, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, section) DO NOTHING',
  ).run(userId, section, grantedBy, Date.now())
}

export function revokeSection(db: DatabaseSync, userId: number, section: SectionName): void {
  db.prepare('DELETE FROM section_grants WHERE user_id = ? AND section = ?').run(userId, section)
}

export function sectionsForUser(db: DatabaseSync, userId: number): SectionName[] {
  const rows = db
    .prepare('SELECT section FROM section_grants WHERE user_id = ? ORDER BY section')
    .all(userId) as Array<{ section: string }>
  return rows.map((r) => r.section).filter(isSectionName)
}

// Full admins always pass; otherwise the signed-in user needs a grant for
// the section. Admin sessions and user sessions are separate cookies, and
// the session middleware populates both flags independently.
export function requireSection(db: DatabaseSync, section: SectionName): RequestHandler {
  return (req, res, next) => {
    if (req.isAdmin) return next()
    const userId = (req.user as { id?: number } | null | undefined)?.id
    if (typeof userId === 'number' && hasSectionGrant(db, userId, section)) return next()
    return res.status(401).json({ error: 'Unauthorized' })
  }
}
