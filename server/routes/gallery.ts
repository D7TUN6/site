import { readdir, readFile } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import type { GalleryEntry } from '../../src/types/content.js'

const ROOT = process.cwd()
const GALLERY_DIR = path.join(ROOT, 'public', 'media', 'gallery')

let cached: GalleryEntry[] | null = null
let cachePromise: Promise<GalleryEntry[]> | null = null

function parseFrontmatter(raw: string): Record<string, unknown> {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) return {}
  const body = match[1]
  const attrs: Record<string, unknown> = {}
  for (const line of body.split('\n')) {
    const sep = line.indexOf(':')
    if (sep === -1) continue
    const key = line.slice(0, sep).trim()
    const rawVal: string = line.slice(sep + 1).trim()
    let val: unknown = rawVal.replace(/^["']|["']$/g, '')
    if (rawVal === 'true') val = true
    else if (rawVal === 'false') val = false
    else if (/^\d+$/.test(rawVal)) val = Number(rawVal)
    else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      val = rawVal.slice(1, -1).split(',').map((s: string) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
    }
    attrs[key] = val
  }
  return attrs
}

async function loadAllEntries(): Promise<GalleryEntry[]> {
  let dirs: Dirent[]
  try {
    dirs = await readdir(GALLERY_DIR, { withFileTypes: true })
  } catch {
    return []
  }
  const entries: GalleryEntry[] = []
  for (const dirent of dirs) {
    if (!dirent.isDirectory()) continue
    const slug = dirent.name
    const mdxPath = path.join(GALLERY_DIR, slug, 'index.mdx')
    try {
      const raw = await readFile(mdxPath, 'utf-8')
      const attrs = parseFrontmatter(raw)
      entries.push({
        slug,
        title: String(attrs.title ?? slug),
        date: String(attrs.date ?? ''),
        tags: Array.isArray(attrs.tags) ? (attrs.tags as string[]) : [],
        images: Array.isArray(attrs.images) ? (attrs.images as string[]) : [],
        cover: attrs.cover ? (String(attrs.cover).startsWith('/') ? String(attrs.cover) : `/media/gallery/${slug}/${String(attrs.cover)}`) : '',
      })
    } catch {
      continue
    }
  }
  entries.sort((a, b) => b.date.localeCompare(a.date))
  return entries
}

function getGalleryEntries(): Promise<GalleryEntry[]> {
  if (cached) return Promise.resolve(cached)
  if (cachePromise) return cachePromise
  cachePromise = loadAllEntries().then((e) => { cached = e; return e })
  return cachePromise
}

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

export function createGalleryRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/entries', async (req, res) => {
    try {
      const artistSlug = typeof req.query.artist_slug === 'string' ? req.query.artist_slug.trim() : ''
      const artistIdParam = typeof req.query.artist_id === 'string' ? req.query.artist_id.trim() : ''

      if (!artistSlug && !artistIdParam) {
        const entries = await getGalleryEntries()
        return res.json({ ok: true, entries })
      }

      const aid = getartistid(db, artistSlug, artistIdParam)
      if (!aid) return res.json({ ok: true, entries: [] })

      const rows = db.prepare(
        "select slug, title, date, tags, cover, images from photos where artist_id = ? order by date desc"
      ).all(aid) as Array<{ slug: string; title: string; date: string; tags: string; cover: string; images: string }>

      const entries = rows.map((r) => ({
        slug: r.slug,
        title: r.title,
        date: r.date,
        tags: (() => { try { return JSON.parse(r.tags) as string[] } catch { return [] } })(),
        images: (() => { try { return JSON.parse(r.images) as string[] } catch { return [] } })(),
        cover: r.cover,
      }))

      return res.json({ ok: true, entries })
    } catch (err) {
      console.error('gallery entries failed', err)
      return res.status(500).json({ error: 'Unable to load gallery' })
    }
  })

  router.get('/entries/:s', async (req, res) => {
    try {
      const slug = req.params.s
      const artistSlug = typeof req.query.artist_slug === 'string' ? req.query.artist_slug.trim() : ''
      const artistIdParam = typeof req.query.artist_id === 'string' ? req.query.artist_id.trim() : ''

      if (!artistSlug && !artistIdParam) {
        const entries = await getGalleryEntries()
        const entry = entries.find((e) => e.slug === slug)
        if (!entry) return res.status(404).json({ error: 'Not found' })
        return res.json({ ok: true, entry })
      }

      const aid = getartistid(db, artistSlug, artistIdParam)
      if (!aid) return res.status(404).json({ error: 'Not found' })

      const row = db.prepare(
        "select slug, title, date, tags, cover, images from photos where artist_id = ? and slug = ? limit 1"
      ).get(aid, slug) as { slug: string; title: string; date: string; tags: string; cover: string; images: string } | undefined
      if (!row) return res.status(404).json({ error: 'Not found' })

      return res.json({
        ok: true,
        entry: {
          slug: row.slug,
          title: row.title,
          date: row.date,
          tags: (() => { try { return JSON.parse(row.tags) as string[] } catch { return [] } })(),
          images: (() => { try { return JSON.parse(row.images) as string[] } catch { return [] } })(),
          cover: row.cover,
        }
      })
    } catch (err) {
      console.error('gallery entry failed', err)
      return res.status(500).json({ error: 'Unable to load entry' })
    }
  })

  router.post('/invalidate', (_req, res) => {
    cached = null
    cachePromise = null
    res.json({ ok: true })
  })

  return router
}
