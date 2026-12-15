import express from 'express'
import type { DatabaseSync } from 'node:sqlite'

export function createCommentsRouter({ db }: { db: DatabaseSync }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_slug TEXT NOT NULL,
      content TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'approved',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS comments_post_slug_idx ON comments(post_slug, status);
  `)

  const router = express.Router()
  router.get('/:postSlug', (req, res) => {
    const rows = db.prepare(
      "SELECT id, post_slug, content, created_at FROM comments WHERE post_slug = ? AND status = 'approved' ORDER BY created_at ASC",
    ).all(req.params.postSlug)
    return res.json({ ok: true, postSlug: req.params.postSlug, comments: rows })
  })
  return router
}
