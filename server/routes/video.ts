import { readdir, readFile } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import type { VideoEntry } from '../../src/types/content.js'

const ROOT = process.cwd()
const VIDEO_DIR = path.join(ROOT, 'public', 'media', 'video')

function parseFrontmatter(raw: string): Record<string, unknown> {
  const match = raw.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!match) return {}
  const body = match[1]
  const attrs: Record<string, unknown> = {}
  for (const line of body.split('\n')) {
    const sep = line.indexOf(':')
    if (sep === -1) continue
    const key = line.slice(0, sep).trim()
    const rawVal = line.slice(sep + 1).trim()
    let val: unknown = rawVal.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n')
    if (rawVal === 'true') val = true
    else if (rawVal === 'false') val = false
    else if (/^\d+$/.test(rawVal)) val = Number(rawVal)
    attrs[key] = val
  }
  const sourcesMatch = raw.match(/^sources:\n((?:[ \t].*(?:\n|$))*)/m)
  if (sourcesMatch) {
    const block = sourcesMatch[1]
    const sources: Array<Record<string, string>> = []
    let current: Record<string, string> | null = null
    for (const line of block.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      if (trimmed.startsWith('- ')) {
        if (current) sources.push(current)
        current = {}
        const rest = trimmed.slice(2)
        if (rest.includes(', ')) {
          for (const part of rest.split(',').map((s) => s.trim())) {
            const [k, ...v] = part.split(':')
            if (k && v.length) current[k.trim()] = v.join(':').trim()
          }
        } else {
          const sep = rest.indexOf(':')
          if (sep !== -1) current[rest.slice(0, sep).trim()] = rest.slice(sep + 1).trim()
        }
      } else if (current) {
        const sep = trimmed.indexOf(':')
        if (sep !== -1) current[trimmed.slice(0, sep).trim()] = trimmed.slice(sep + 1).trim()
      }
    }
    if (current) sources.push(current)
    attrs.sources = sources as unknown[]
  }
  return attrs
}

async function loadVideoEntries(): Promise<VideoEntry[]> {
  let dirs: Dirent[]
  try {
    dirs = await readdir(VIDEO_DIR, { withFileTypes: true })
  } catch {
    return []
  }
  const entries: VideoEntry[] = []
  for (const dirent of dirs) {
    if (!dirent.isDirectory()) continue
    const slug = dirent.name
    const mdxPath = path.join(VIDEO_DIR, slug, 'index.mdx')
    try {
      const raw = await readFile(mdxPath, 'utf-8')
      const attrs = parseFrontmatter(raw)
      const contentBody = raw.replace(/^---[\s\S]*?---\n?/, '').trim()
      const description = attrs.description ? String(attrs.description) : contentBody || ''
      const chapters = parseChapters(
        `${attrs.description ? String(attrs.description) : ''}\n${contentBody}`,
      )
      entries.push({
        slug,
        title: String(attrs.title ?? slug),
        date: String(attrs.date ?? ''),
        duration: typeof attrs.duration === 'number' ? attrs.duration : null,
        thumbnail: attrs.thumbnail ? (String(attrs.thumbnail).startsWith('/') ? String(attrs.thumbnail) : `/media/video/${slug}/videos/${String(attrs.thumbnail)}`) : '',
        sources: Array.isArray(attrs.sources) ? (attrs.sources as Array<{ url: string; type: string; resolution?: string }>) : [],
        description,
        chapters,
      })
    } catch {
      continue
    }
  }
  entries.sort((a, b) => b.date.localeCompare(a.date))
  return entries
}

type VideoChapter = { time: number; title: string }

function parseTimestamp(value: string): number | null {
  const parts = value.split(':').map((part) => Number(part))
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parts[0] * 3600 + parts[1] * 60 + parts[2]
}

function parseChapters(text: string): VideoChapter[] {
  const chapters: VideoChapter[] = []
  const seen = new Set<number>()
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:[-\u2013\u2014:.)\]]\s*)?(.+?)\s*$/)
    if (!match) continue
    const time = parseTimestamp(match[1])
    const title = match[2].trim()
    if (time === null || !title || /^https?:\/\//i.test(title) || seen.has(time)) continue
    seen.add(time)
    chapters.push({ time, title })
  }
  chapters.sort((a, b) => a.time - b.time)
  return chapters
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

export function createVideoRouter({ db }: { db: DatabaseSync }) {
  const router = express.Router()

  router.get('/entries', async (req, res) => {
    try {
      const artistSlug = typeof req.query.artist_slug === 'string' ? req.query.artist_slug.trim() : ''
      const artistIdParam = typeof req.query.artist_id === 'string' ? req.query.artist_id.trim() : ''

      if (!artistSlug && !artistIdParam) {
        const entries = await loadVideoEntries()
        return res.json({ ok: true, entries })
      }

      const aid = getartistid(db, artistSlug, artistIdParam)
      if (!aid) return res.json({ ok: true, entries: [] })

      const rows = db.prepare(
        "select slug, title, date, duration, thumbnail, description from videos where artist_id = ? order by date desc"
      ).all(aid) as Array<{ slug: string; title: string; date: string; duration: number | null; thumbnail: string; description: string }>

      return res.json({
        ok: true,
        entries: rows.map((row) => ({ ...row, chapters: parseChapters(row.description ?? '') })),
      })
    } catch (err) {
      console.error('video entries failed', err)
      return res.status(500).json({ error: 'Unable to load video entries' })
    }
  })

  router.get('/entries/:s', async (req, res) => {
    try {
      const slug = req.params.s
      const artistSlug = typeof req.query.artist_slug === 'string' ? req.query.artist_slug.trim() : ''
      const artistIdParam = typeof req.query.artist_id === 'string' ? req.query.artist_id.trim() : ''

      if (!artistSlug && !artistIdParam) {
        const entries = await loadVideoEntries()
        const entry = entries.find((e) => e.slug === slug)
        if (!entry) return res.status(404).json({ error: 'Not found' })
        return res.json({ ok: true, entry })
      }

      const aid = getartistid(db, artistSlug, artistIdParam)
      if (!aid) return res.status(404).json({ error: 'Not found' })

      const row = db.prepare(
        "select slug, title, date, duration, thumbnail, description from videos where artist_id = ? and slug = ? limit 1"
      ).get(aid, slug) as { slug: string; title: string; date: string; duration: number | null; thumbnail: string; description: string } | undefined
      if (!row) return res.status(404).json({ error: 'Not found' })

      return res.json({ ok: true, entry: { ...row, chapters: parseChapters(row.description ?? '') } })
    } catch (err) {
      console.error('video entry failed', err)
      return res.status(500).json({ error: 'Unable to load entry' })
    }
  })

  return router
}
