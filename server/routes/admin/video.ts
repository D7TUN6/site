import { mkdir, readdir, readFile, writeFile, rm, access } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import busboy from 'busboy'
import express from 'express'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { requireAdmin } from '../../middleware/require-auth.js'
import { ROOT, slugify } from './shared.js'
import { convertVideoToHls, generateVideoThumbnail, generateVideoThumbnails, spawnRebuild, exists } from '../../lib/media-convert.js'
import { getOrder, setOrder, applyOrder } from './order-utils.js'

const VIDEO_ROOT = path.join(ROOT, 'public', 'media', 'video')
const VIDEO_EXT = new Set(['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v'])

function yamlDoubleQuoted(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
}

async function writeMdx(slug: string, data: { title: string; date: string; thumbnail: string; description?: string; sources: Array<{ url: string; type: string; resolution?: string }> }) {
  const dir = path.join(VIDEO_ROOT, slug)
  await mkdir(dir, { recursive: true })
  const cleanScalar = (v: string) => v.replace(/[\r\n]+/g, ' ').trim()
  const sourcesStr = data.sources.map((s) => `  - url: ${cleanScalar(s.url)}\n    type: ${cleanScalar(s.type)}`).join('\n')
  const mdx = `---
title: "${yamlDoubleQuoted(data.title)}"
date: "${yamlDoubleQuoted(data.date)}"
thumbnail: "${yamlDoubleQuoted(data.thumbnail)}"
description: "${yamlDoubleQuoted(data.description || '')}"
sources:
${sourcesStr}
---
`
  await writeFile(path.join(dir, 'index.mdx'), mdx, 'utf-8')
}

export function createAdminVideoRouter() {
  const router = express.Router()

  router.get('/', requireAdmin, async (_req, res) => {
    try {
      const dirents = await readdir(VIDEO_ROOT, { withFileTypes: true }).catch(() => [])
      const entries: unknown[] = []
      for (const d of dirents) {
        if (!d.isDirectory()) continue
        const dir = path.join(VIDEO_ROOT, d.name)
        const mdxMeta = { title: d.name, date: '', thumbnail: '', description: '', sources: [] as Array<{ url: string; type: string; resolution?: string }> }
        try {
          const raw = await readFile(path.join(dir, 'index.mdx'), 'utf-8')
          const titleM = raw.match(/^title:\s*"([^"]*)"/m)
          const dateM = raw.match(/^date:\s*"([^"]*)"/m)
          const thumbM = raw.match(/^thumbnail:\s*"([^"]*)"/m)
          const descM = raw.match(/^description:\s*"([^"]*)"/m)
          if (titleM) mdxMeta.title = titleM[1]
          if (dateM) mdxMeta.date = dateM[1]
          if (thumbM) mdxMeta.thumbnail = thumbM[1]
          if (descM) mdxMeta.description = descM[1].replace(/\\n/g, '\n')
          const sourcesSection = raw.match(/^sources:\n((?:\s+- .+\n?)*)/m)
          if (sourcesSection) {
            mdxMeta.sources = sourcesSection[1].trim().split('\n').map((line) => {
              const item: Record<string, string> = {}
              const parts = line.replace(/^\s*-\s*/, '').split(',').map((s) => s.trim())
              for (const part of parts) {
                const [k, ...v] = part.split(':')
                if (k && v.length) item[k.trim()] = v.join(':').trim()
              }
              return item as { url: string; type: string; resolution?: string }
            })
          }
        } catch { /* ok */ }
        entries.push({ slug: d.name, ...mdxMeta })
      }
      entries.sort((a: unknown, b: unknown) => String((b as Record<string, string>).date).localeCompare(String((a as Record<string, string>).date)))
      const videoOrder = await getOrder(VIDEO_ROOT)
      return res.status(200).json({ ok: true, entries: applyOrder(entries as Array<{ slug: string }>, VIDEO_ROOT, videoOrder) as typeof entries })
    } catch (err) {
      console.error('admin video list failed', err)
      return res.status(500).json({ error: 'Unable to list video entries' })
    }
  })

  router.post('/', enforceSameOrigin, requireAdmin, async (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : ''
    if (!title) return res.status(400).json({ error: 'title is required' })
    const slug = slugify(title)
    if (!slug) return res.status(400).json({ error: 'Invalid title' })
    const dir = path.join(VIDEO_ROOT, slug)
    try { await access(dir); return res.status(409).json({ error: 'Entry with this slug already exists' }) } catch { /* ok */ }

    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : new Date().toISOString().split('T')[0]
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''

    try {
      await mkdir(dir, { recursive: true })
      await writeMdx(slug, { title, date, description, thumbnail: '', sources: [] })

      spawnRebuild()
      return res.status(200).json({ ok: true, slug })
    } catch (err) {
      console.error('admin video create failed', err)
      return res.status(500).json({ error: 'Unable to create video entry' })
    }
  })

  router.post('/:slug/upload', enforceSameOrigin, requireAdmin, async (req, res) => {
    const slug = path.basename(String(req.params.slug).replace(/[^a-z0-9-]/g, ''))
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const entryDir = path.join(VIDEO_ROOT, slug)
    try { await access(entryDir) } catch { return res.status(404).json({ error: 'Entry not found' }) }

    const contentType = req.headers['content-type'] || ''
    if (!contentType.includes('multipart/form-data')) return res.status(400).json({ error: 'Expected multipart/form-data' })

    const videoDir = path.join(entryDir, 'videos')
    await mkdir(videoDir, { recursive: true })

    let savedFile = ''
    try {
      await new Promise<void>((resolve, reject) => {
        const bb = busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024 * 1024, files: 1 } })
        bb.on('file', (_field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
          const ext = path.extname(info.filename).toLowerCase()
          if (!VIDEO_EXT.has(ext)) { stream.resume(); return }
          const filename = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`
          const dest = path.join(videoDir, filename)
          savedFile = filename
          const ws = createWriteStream(dest)
          stream.pipe(ws)
          new Promise<void>((r, j) => { ws.on('finish', r); ws.on('error', j); stream.on('error', j) })
        })
        bb.on('error', reject)
        bb.on('finish', resolve)
        req.pipe(bb)
      })

      if (!savedFile) return res.status(400).json({ error: 'No valid video file received' })

      const srcPath = path.join(videoDir, savedFile)
      const { playlist, thumbnail } = await convertVideoToHls(srcPath, videoDir, savedFile)

      const mdx = { title: slug, date: '', thumbnail: '', description: '', sources: [] as Array<{ url: string; type: string; resolution?: string }> }
      try {
        const raw = await readFile(path.join(entryDir, 'index.mdx'), 'utf-8')
        const titleM = raw.match(/^title:\s*"([^"]*)"/m)
        const dateM = raw.match(/^date:\s*"([^"]*)"/m)
        const descM = raw.match(/^description:\s*"([^"]*)"/m)
        if (titleM) mdx.title = titleM[1]
        if (dateM) mdx.date = dateM[1]
        if (descM) mdx.description = descM[1]
      } catch { /* ok */ }

      const fullThumbnail = `/media/video/${slug}/videos/${thumbnail}`
      mdx.thumbnail = fullThumbnail
      mdx.sources = [
        { url: `/media/video/${slug}/videos/${playlist}`, type: 'application/vnd.apple.mpegurl', resolution: '720p' },
      ]

      await writeMdx(slug, mdx)

      spawnRebuild()
      return res.json({ ok: true, slug, thumbnail: fullThumbnail, playlist })
    } catch (err) {
      console.error('admin video upload failed', err)
      return res.status(500).json({ error: 'Unable to upload video' })
    }
  })

  router.patch('/:slug', enforceSameOrigin, requireAdmin, async (req, res) => {
    const slug = path.basename(String(req.params.slug).replace(/[^a-z0-9-]/g, ''))
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const entryDir = path.join(VIDEO_ROOT, slug)
    try { await access(entryDir) } catch { return res.status(404).json({ error: 'Entry not found' }) }

    const mdx = { title: slug, date: '', thumbnail: '', description: '', sources: [] as Array<{ url: string; type: string; resolution?: string }> }
    try {
      const raw = await readFile(path.join(entryDir, 'index.mdx'), 'utf-8')
      const titleM = raw.match(/^title:\s*"([^"]*)"/m)
      const dateM = raw.match(/^date:\s*"([^"]*)"/m)
      const thumbM = raw.match(/^thumbnail:\s*"([^"]*)"/m)
      const descM = raw.match(/^description:\s*"([^"]*)"/m)
      if (titleM) mdx.title = titleM[1]
      if (dateM) mdx.date = dateM[1]
      if (thumbM) mdx.thumbnail = thumbM[1].startsWith('/') ? thumbM[1] : `/media/video/${slug}/videos/${thumbM[1]}`
      if (descM) mdx.description = descM[1]
    } catch { /* ok */ }

    if (typeof req.body?.title === 'string') mdx.title = req.body.title.trim()
    if (typeof req.body?.date === 'string') mdx.date = req.body.date.trim()
    if (typeof req.body?.description === 'string') mdx.description = req.body.description.trim()

    try {
      await writeMdx(slug, mdx)

      spawnRebuild()
      return res.status(200).json({ ok: true })
    } catch (err) {
      console.error('admin video patch failed', err)
      return res.status(500).json({ error: 'Unable to update entry' })
    }
  })

  router.delete('/:slug', enforceSameOrigin, requireAdmin, async (req, res) => {
    const slug = path.basename(String(req.params.slug).replace(/[^a-z0-9-]/g, ''))
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const entryDir = path.join(VIDEO_ROOT, slug)
    try { await access(entryDir) } catch { return res.status(404).json({ error: 'Entry not found' }) }
    try {
      await rm(entryDir, { recursive: true, force: true })

      spawnRebuild()
      return res.status(200).json({ ok: true })
    } catch (err) {
      console.error('admin video delete failed', err)
      return res.status(500).json({ error: 'Unable to delete entry' })
    }
  })

  router.post('/reorder', enforceSameOrigin, requireAdmin, async (req, res) => {
    try {
      const order = Array.isArray(req.body?.order) ? req.body.order as string[] : []
      if (order.length === 0) return res.status(400).json({ error: 'Order array required' })
      await setOrder(VIDEO_ROOT, order)
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin video reorder failed', err)
      return res.status(500).json({ error: 'Unable to reorder' })
    }
  })

  router.post('/:slug/generate-thumbnails', enforceSameOrigin, requireAdmin, async (req, res) => {
    const slug = path.basename(String(req.params.slug).replace(/[^a-z0-9-]/g, ''))
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const entryDir = path.join(VIDEO_ROOT, slug)
    const videoDir = path.join(entryDir, 'videos')
    try { await access(videoDir) } catch { return res.status(404).json({ error: 'No video files found' }) }

    try {
      const dirents = await readdir(videoDir)
      const videoFile = dirents.find((f) => VIDEO_EXT.has(path.extname(f).toLowerCase()) || f.endsWith('.ts'))
      if (!videoFile) return res.status(404).json({ error: 'No source video found' })

      const thumbs = await generateVideoThumbnails(path.join(videoDir, videoFile), videoDir)
      const publicThumbs = thumbs.map((t) => `/media/video/${slug}/videos/${t}`)
      return res.json({ ok: true, thumbnails: publicThumbs })
    } catch (err) {
      console.error('thumbnail generation failed', err)
      return res.status(500).json({ error: 'Unable to generate thumbnails' })
    }
  })

  router.post('/:slug/thumbnail', enforceSameOrigin, requireAdmin, async (req, res) => {
    const slug = path.basename(String(req.params.slug).replace(/[^a-z0-9-]/g, ''))
    if (!slug) return res.status(400).json({ error: 'Invalid slug' })
    const entryDir = path.join(VIDEO_ROOT, slug)
    try { await access(entryDir) } catch { return res.status(404).json({ error: 'Entry not found' }) }

    let thumbnail = ''

    const contentType = req.headers['content-type'] || ''
    if (contentType.includes('multipart/form-data')) {
      const videoDir = path.join(entryDir, 'videos')
      await mkdir(videoDir, { recursive: true })
      try {
        await new Promise<void>((resolve, reject) => {
          const bb = busboy({ headers: req.headers, limits: { fileSize: 10 * 1024 * 1024, files: 1 } })
          bb.on('file', (_field: string, stream: NodeJS.ReadableStream, info: { filename: string }) => {
            const ext = path.extname(info.filename).toLowerCase()
            if (!['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) { stream.resume(); return }
            const filename = `thumb-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`
            const dest = path.join(videoDir, filename)
            thumbnail = `/media/video/${slug}/videos/${filename}`
            const ws = createWriteStream(dest)
            stream.pipe(ws)
            new Promise<void>((r, j) => { ws.on('finish', r); ws.on('error', j); stream.on('error', j) })
          })
          bb.on('error', reject)
          bb.on('finish', resolve)
          req.pipe(bb)
        })
      } catch {
        return res.status(500).json({ error: 'Unable to upload thumbnail' })
      }
    } else {
      thumbnail = typeof req.body?.thumbnail === 'string' ? req.body.thumbnail.trim() : ''
    }

    if (!thumbnail) return res.status(400).json({ error: 'thumbnail is required' })

    const mdx = { title: slug, date: '', thumbnail: '', description: '', sources: [] as Array<{ url: string; type: string; resolution?: string }> }
    try {
      const raw = await readFile(path.join(entryDir, 'index.mdx'), 'utf-8')
      const titleM = raw.match(/^title:\s*"([^"]*)"/m)
      const dateM = raw.match(/^date:\s*"([^"]*)"/m)
      const descM = raw.match(/^description:\s*"([^"]*)"/m)
      const sourcesSection = raw.match(/^sources:\n((?:\s+- .+\n?)*)/m)
      if (titleM) mdx.title = titleM[1]
      if (dateM) mdx.date = dateM[1]
      if (descM) mdx.description = descM[1].replace(/\\n/g, '\n')
      if (sourcesSection) {
        mdx.sources = sourcesSection[1].trim().split('\n').map((line) => {
          const item: Record<string, string> = {}
          const parts = line.replace(/^\s*-\s*/, '').split(',').map((s) => s.trim())
          for (const part of parts) {
            const [k, ...v] = part.split(':')
            if (k && v.length) item[k.trim()] = v.join(':').trim()
          }
          return item as { url: string; type: string; resolution?: string }
        })
      }
    } catch { /* ok */ }

    mdx.thumbnail = thumbnail.startsWith('/') ? thumbnail : `/media/video/${slug}/videos/${thumbnail}`

    try {
      await writeMdx(slug, mdx)

      spawnRebuild()
      return res.json({ ok: true, thumbnail: mdx.thumbnail })
    } catch (err) {
      console.error('thumbnail update failed', err)
      return res.status(500).json({ error: 'Unable to update thumbnail' })
    }
  })

  return router
}
