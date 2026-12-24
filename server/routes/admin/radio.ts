import { spawn } from 'node:child_process'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import express from 'express'
import type { DatabaseSync } from 'node:sqlite'
import { enforceSameOrigin } from '../../lib/request-origin.js'
import { requireAdmin } from '../../middleware/require-auth.js'
import { ROOT } from './shared.js'
import {
  createJingle,
  deleteJingle,
  getJingle,
  listJingles,
  topTrackStats,
  updateJingle,
} from '../../lib/radio-stats.js'
import {
  JINGLE_DIR,
  ensureRadioAssets,
  loadRadioCatalog,
} from '../../lib/radio-programming.js'
import { requestRadioRebuild } from '../../lib/radio-scheduler.js'

const RADIO_ROOT = path.join(ROOT, 'public', 'media', 'radio')

async function writeScheduleJson(schedule: Array<{ day: string; start: string; end: string; label: string }>) {
  await writeFile(path.join(RADIO_ROOT, 'schedule.json'), JSON.stringify(schedule, null, 2), 'utf-8')
}

async function readScheduleJson(): Promise<Array<{ day: string; start: string; end: string; label: string }>> {
  try {
    const raw = await readFile(path.join(RADIO_ROOT, 'schedule.json'), 'utf-8')
    return JSON.parse(raw) as Array<{ day: string; start: string; end: string; label: string }>
  } catch {
    return []
  }
}

async function readAnalysisSummary() {
  try {
    const raw = await readFile(path.join(ROOT, 'src', 'generated', 'radio-analysis.json'), 'utf8')
    const parsed = JSON.parse(raw) as { generatedAt?: string; tracks?: Array<{ bucket?: string }> }
    const buckets: Record<string, number> = {}
    for (const t of parsed.tracks || []) {
      const b = t.bucket || 'unknown'
      buckets[b] = (buckets[b] || 0) + 1
    }
    return { generatedAt: parsed.generatedAt || null, analysed: (parsed.tracks || []).length, buckets }
  } catch {
    return { generatedAt: null, analysed: 0, buckets: {} as Record<string, number> }
  }
}

type AnalyzeState = { running: boolean; startedAt: number | null; error: string | null; output: string }
let analyzeState: AnalyzeState = { running: false, startedAt: null, error: null, output: '' }

function startAnalysis(manifestPath: string, db: DatabaseSync): boolean {
  if (analyzeState.running) return false
  const out = path.join(ROOT, 'src', 'generated', 'radio-analysis.json')
  analyzeState = { running: true, startedAt: Date.now(), error: null, output: '' }
  const args = [
    manifestPath,
    out,
    '--extra-manifest',
    path.join(ROOT, 'src', 'generated', 'analogue-manifest.json'),
    '--extra-manifest',
    path.join(ROOT, 'src', 'generated', 'exethyl-manifest.json'),
    '--jobs',
    '3',
  ]
  const child = spawn('bash', [path.join(ROOT, 'scripts', 'radio', 'analyze.sh'), ...args], {
    cwd: ROOT,
    env: { ...process.env, RADIO_ROOT: ROOT },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let tail = ''
  const collect = (chunk: Buffer) => {
    tail = (tail + chunk.toString()).slice(-4000)
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  child.on('error', (err) => {
    analyzeState = { running: false, startedAt: analyzeState.startedAt, error: err.message, output: tail }
  })
  child.on('close', (code) => {
    analyzeState = {
      running: false,
      startedAt: analyzeState.startedAt,
      error: code === 0 ? null : `analysis exited with ${code}`,
      output: tail,
    }
    if (code === 0) {
      requestRadioRebuild(ROOT, db, { live: true })
    }
  })
  return true
}

function jingleInput(body: Record<string, unknown>) {
  return {
    text: typeof body.text === 'string' ? body.text : '',
    slug: typeof body.slug === 'string' ? body.slug : undefined,
    variant: typeof body.variant === 'string' ? body.variant : undefined,
    speed: typeof body.speed === 'number' ? body.speed : undefined,
    pitch: typeof body.pitch === 'number' ? body.pitch : undefined,
    throat: typeof body.throat === 'number' ? body.throat : undefined,
    mouth: typeof body.mouth === 'number' ? body.mouth : undefined,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
  }
}

export function createAdminRadioRouter({ db, manifestPath }: { db: DatabaseSync; manifestPath: string }) {
  const router = express.Router()

  router.get('/', requireAdmin, async (_req, res) => {
    try {
      const catalog = await loadRadioCatalog(ROOT)
      const schedule = await readScheduleJson()
      res.status(200).json({
        ok: true,
        tracks: catalog.tracks.map((t) => t.title),
        schedule,
        jingles: listJingles(db),
        analysis: await readAnalysisSummary(),
        analyze: analyzeState,
        buckets: {
          heavy: catalog.heavy.length,
          deep: catalog.deep.length,
          night: catalog.night.length,
          rejected: catalog.rejected.length,
          hard: catalog.hard.length,
          normal: catalog.normal.length,
          ambient: catalog.ambient.length,
          light: catalog.light.length,
          liminal: catalog.liminal.length,
          day: catalog.day.length,
        },
        stats: topTrackStats(db, 15),
      })
    } catch (err) {
      console.error('admin radio list failed', err)
      res.status(500).json({ error: 'Unable to list radio data' })
    }
  })

  router.post('/schedule', enforceSameOrigin, requireAdmin, async (req, res) => {
    const schedule = Array.isArray(req.body?.schedule) ? req.body.schedule as Array<{ day: string; start: string; end: string; label: string }> : []
    if (schedule.length === 0) return res.status(400).json({ error: 'schedule is required' })
    try {
      await writeScheduleJson(schedule)
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin radio schedule failed', err)
      return res.status(500).json({ error: 'Unable to update schedule' })
    }
  })

  router.post('/rebuild', enforceSameOrigin, requireAdmin, async (_req, res) => {
    try {
      const result = await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true, ...result })
    } catch (err) {
      console.error('admin radio rebuild failed', err)
      return res.status(500).json({ error: 'Unable to rebuild playlists' })
    }
  })

  // Old name kept so existing bookmarks still work.
  router.post('/regenerate-stream', enforceSameOrigin, requireAdmin, async (_req, res) => {
    try {
      const result = await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true, ...result })
    } catch (err) {
      console.error('admin radio regenerate failed', err)
      return res.status(500).json({ error: 'Unable to rebuild playlists' })
    }
  })

  router.post('/jingles', enforceSameOrigin, requireAdmin, async (req, res) => {
    const input = jingleInput(req.body || {})
    if (!input.text.trim()) return res.status(400).json({ error: 'text is required' })
    try {
      const jingle = createJingle(db, input)
      await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true, jingle: getJingle(db, jingle.id) })
    } catch (err) {
      console.error('admin radio create jingle failed', err)
      return res.status(500).json({ error: 'Unable to create jingle' })
    }
  })

  router.put('/jingles/:id', enforceSameOrigin, requireAdmin, async (req, res) => {
    const id = Number(req.params.id)
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid jingle id' })
    try {
      const jingle = updateJingle(db, id, jingleInput(req.body || {}))
      if (!jingle) return res.status(404).json({ error: 'Jingle not found' })
      await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true, jingle })
    } catch (err) {
      console.error('admin radio update jingle failed', err)
      return res.status(500).json({ error: 'Unable to update jingle' })
    }
  })

  router.post('/jingles/:id/regenerate', enforceSameOrigin, requireAdmin, async (req, res) => {
    const id = Number(req.params.id)
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid jingle id' })
    try {
      const jingle = getJingle(db, id)
      if (!jingle) return res.status(404).json({ error: 'Jingle not found' })
      // Touch updated_at so ensureRadioAssets re-renders this file.
      updateJingle(db, id, { text: jingle.text })
      await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin radio regenerate jingle failed', err)
      return res.status(500).json({ error: 'Unable to regenerate jingle' })
    }
  })

  router.delete('/jingles/:id', enforceSameOrigin, requireAdmin, async (req, res) => {
    const id = Number(req.params.id)
    if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid jingle id' })
    try {
      const jingle = getJingle(db, id)
      if (!jingle) return res.status(404).json({ error: 'Jingle not found' })
      deleteJingle(db, id)
      await rm(path.join(ROOT, JINGLE_DIR, jingle.fileName), { force: true }).catch(() => {})
      await ensureRadioAssets(ROOT, db)
      requestRadioRebuild(ROOT, db, { live: true })
      return res.json({ ok: true })
    } catch (err) {
      console.error('admin radio delete jingle failed', err)
      return res.status(500).json({ error: 'Unable to delete jingle' })
    }
  })

  router.post('/analyze', enforceSameOrigin, requireAdmin, (req, res) => {
    const started = startAnalysis(manifestPath, db)
    if (!started) return res.status(409).json({ error: 'Analysis already running', analyze: analyzeState })
    res.json({ ok: true, analyze: analyzeState })
  })

  router.get('/analyze', requireAdmin, (_req, res) => {
    res.json({ ok: true, analyze: analyzeState })
  })

  router.get('/stats', requireAdmin, (_req, res) => {
    res.json({ ok: true, stats: topTrackStats(db, 50) })
  })

  return router
}
