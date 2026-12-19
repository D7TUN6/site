import express from 'express'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

const ROOT = process.cwd()
const MANIFEST_PATH = path.join(ROOT, 'src', 'generated', 'release-manifest.json')

function getartistid(db: DatabaseSync, slug?: string, id?: string): number | null {
  if (slug) {
    const row = db.prepare("select id from artists where slug = ? and status = 'approved'").get(slug) as { id: number } | undefined
    return row?.id ?? null
  }
  if (id) {
    const n = Number(id)
    if (!Number.isFinite(n)) return null
    const row = db.prepare("select id from artists where id = ? and status = 'approved'").get(n) as { id: number } | undefined
    return row?.id ?? null
  }
  const row = db.prepare("select id from artists where slug = 'd7tun6' and status = 'approved'").get() as { id: number } | undefined
  return row?.id ?? null
}

export function createReleaseRouter({ db, manifestPath = MANIFEST_PATH }: { db: DatabaseSync; manifestPath?: string }) {
  const router = express.Router()

  router.get('/manifest', async (req, res) => {
    try {
      const artistSlug = typeof req.query.artist_slug === 'string' ? req.query.artist_slug.trim() : ''
      const artistIdParam = typeof req.query.artist_id === 'string' ? req.query.artist_id.trim() : ''

      if (!artistSlug && !artistIdParam) {
        try {
          const raw = await readFile(manifestPath, 'utf-8')
          const manifest = JSON.parse(raw)
          return res.json(manifest)
        } catch (err) {
          if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') throw err
          return res.json({ generatedAt: '', releases: [] })
        }
      }

      const aid = getartistid(db, artistSlug, artistIdParam)
      if (!aid) return res.json([])

      const rels = db.prepare(
        "select id, slug, album_name, release_date, release_type, hidden, genre_en, genre_ru, notes from releases where artist_id = ? order by release_date desc"
      ).all(aid) as Array<{ id: number; slug: string; album_name: string; release_date: string; release_type: string; hidden: number; genre_en: string; genre_ru: string; notes: string }>

      const result = rels.map((rel) => {
        const tracks = db.prepare(
          "select track_index, title, duration, stream_url, preview_url, source_url from tracks where release_id = ? order by track_index asc"
        ).all(rel.id) as Array<{ track_index: number; title: string; duration: number | null; stream_url: string; preview_url: string | null; source_url: string | null }>

        return {
          slug: rel.slug,
          albumName: rel.album_name,
          releaseDate: rel.release_date,
          releaseType: rel.release_type,
          hidden: Boolean(rel.hidden),
          genre: { en: rel.genre_en, ru: rel.genre_ru },
          notes: rel.notes,
          tracks: tracks.map((t) => ({
            index: t.track_index,
            title: t.title,
            duration: t.duration,
            streamUrl: t.stream_url,
            previewUrl: t.preview_url,
            sourceUrl: t.source_url,
          })),
        }
      })

      return res.json(result)
    } catch (err) {
      console.error('Failed to read release manifest:', err)
      res.status(500).json({ error: 'Unable to read release manifest' })
    }
  })

  return router
}
