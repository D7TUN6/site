import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { listJingles } from './radio-stats.js'
import {
  buildLinearSchedule,
  buildSstvPlan,
  loadRadioCatalog,
  placeholderEntry,
  renderSstv,
  SCHEDULE_DIR,
  writeActiveCyclePlaylist,
  writeSchedulePlan,
  type RadioCatalog,
  type RadioMode,
  type RadioScheduleEntry,
  type RadioSchedulePlan,
} from './radio-programming.js'

type SchedulerState = {
  active: RadioSchedulePlan | null
  pending: RadioSchedulePlan | null
  rebuilding: boolean
  promoteOnFinish: boolean
  placeholderActive: boolean
  placeholderStart: number
  lastFingerprint: string
  lastSstvAt: number
  sstvRunning: boolean
  nonce: number
  rebuildQueued: boolean
  startedAt: number
}

const state: SchedulerState = {
  active: null,
  pending: null,
  rebuilding: false,
  promoteOnFinish: false,
  placeholderActive: false,
  placeholderStart: 0,
  lastFingerprint: '',
  lastSstvAt: 0,
  sstvRunning: false,
  nonce: 0,
  rebuildQueued: false,
  startedAt: 0,
}

let timer: ReturnType<typeof setInterval> | null = null
let rootRef = ''
let dbRef: DatabaseSync | null = null

const MANIFEST_FILES = [
  'release-manifest.json',
  'analogue-manifest.json',
  'exethyl-manifest.json',
  'unreleases-manifest.json',
  'radio-analysis.json',
]

export function modeAt(ms = Date.now()): RadioMode {
  const hour = new Date(ms).getHours()
  return hour >= 0 && hour < 6 ? 'night' : 'day'
}

function nextModeBoundary(now = Date.now()): number {
  const d = new Date(now)
  const next = new Date(now)
  const hour = d.getHours()
  if (hour < 6) next.setHours(6, 0, 0, 0)
  else {
    next.setHours(24, 0, 0, 0)
  }
  return next.getTime()
}

function retimePlan(plan: RadioSchedulePlan, startAt: number): RadioSchedulePlan {
  let cursor = startAt
  const entries = plan.entries.map((entry) => {
    const duration = Math.max(1, entry.duration)
    const next: RadioScheduleEntry = {
      ...entry,
      startAt: cursor,
      endAt: cursor + duration * 1000,
      startLocal: localIso(cursor),
    }
    cursor = next.endAt
    return next
  })
  return { ...plan, startAt, endAt: cursor, generatedAt: new Date().toISOString(), entries }
}

function localIso(ms: number): string {
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function fingerprint(): Promise<string> {
  const parts: string[] = []
  for (const name of MANIFEST_FILES) {
    try {
      const info = await stat(path.join(rootRef, 'src', 'generated', name))
      parts.push(`${name}:${info.size}:${Math.round(info.mtimeMs)}`)
    } catch {
      parts.push(`${name}:miss`)
    }
  }
  if (dbRef) {
    for (const jingle of listJingles(dbRef)) {
      parts.push(`j:${jingle.id}:${jingle.enabled ? 1 : 0}:${jingle.updatedAt}:${jingle.text.length}`)
    }
  }
  return parts.join('|')
}

function entryTitleWindow(plan: RadioSchedulePlan | null, now: number, count = 4): string[] {
  if (!plan) return []
  const tracks = plan.entries.filter((e) => e.kind === 'track')
  if (tracks.length === 0) return []
  let startIndex = tracks.findIndex((e) => e.endAt > now)
  if (startIndex < 0) startIndex = 0
  const out: string[] = []
  for (let i = 0; i < tracks.length && out.length < count; i++) {
    out.push(tracks[(startIndex + i) % tracks.length].title)
  }
  return out
}

async function refreshSstv(force = false): Promise<void> {
  if (state.sstvRunning) return
  const now = Date.now()
  if (!force && now - state.lastSstvAt < 20 * 60_000) return
  state.sstvRunning = true
  try {
    const catalog: RadioCatalog = await loadRadioCatalog(rootRef)
    const dayPlan = state.active?.mode === 'day' ? state.active : state.pending?.mode === 'day' ? state.pending : null
    const nightPlan = state.active?.mode === 'night' ? state.active : state.pending?.mode === 'night' ? state.pending : null
    const plan = buildSstvPlan(
      catalog,
      entryTitleWindow(dayPlan, now),
      entryTitleWindow(nightPlan, now),
      now,
    )
    await renderSstv(rootRef, plan)
    state.lastSstvAt = Date.now()
  } catch (err) {
    console.error('radio: SSTV refresh failed', err)
  } finally {
    state.sstvRunning = false
  }
}

async function publish(plan: RadioSchedulePlan, placeholderActive: boolean): Promise<void> {
  state.active = plan
  state.placeholderActive = placeholderActive
  if (placeholderActive) state.placeholderStart = Date.now()
  await writeSchedulePlan(rootRef, plan, true)
}

async function buildPending(mode: RadioMode, promoteOnFinish: boolean): Promise<void> {
  if (state.rebuilding) {
    state.rebuildQueued = true
    return
  }
  state.rebuilding = true
  state.promoteOnFinish = promoteOnFinish
  const started = Date.now()
  const startedFp = await fingerprint().catch(() => '')
  try {
    const plan = await buildLinearSchedule(rootRef, dbRef, mode, started, ++state.nonce)
    // The schedule may have taken a few seconds to assemble (voice/asset
    // scanning). Re-time it at promotion/publish time so local start times
    // stay truthful.
    const now = Date.now()
    if (state.placeholderActive || !state.active) {
      const published = retimePlan(plan, now)
      await publish(published, false)
      console.log(`radio: deployed ${published.mode} cycle ${published.cycleId} (${published.entries.length} entries)`)
    } else if (promoteOnFinish) {
      // New tracks deployed live: finish rebuilding in the background, then
      // restart the transmission with the new cycle immediately.
      const published = retimePlan(plan, now)
      await publish(published, false)
      console.log(`radio: live deploy restarted ${published.mode} cycle ${published.cycleId}`)
    } else {
      state.pending = plan
      console.log(`radio: prepared ${mode} cycle ${plan.cycleId} for next boundary`)
    }
    state.lastFingerprint = startedFp
    void refreshSstv(true)
  } catch (err) {
    console.error(`radio: cycle rebuild (${mode}) failed`, err)
  } finally {
    state.rebuilding = false
    const queued = state.rebuildQueued
    state.rebuildQueued = false
    if (queued) {
      const modeNow = modeAt()
      void buildPending(modeNow, true)
    }
  }
}

async function promotePending(): Promise<boolean> {
  if (!state.pending) return false
  const plan = retimePlan(state.pending, Date.now())
  state.pending = null
  await publish(plan, false)
  state.lastSstvAt = 0
  void refreshSstv(true)
  console.log(`radio: promoted ${plan.mode} cycle ${plan.cycleId}`)
  return true
}

async function tick(): Promise<void> {
  if (!rootRef) return
  const now = Date.now()

  // Catalog changes (new manifests, analysis, enabled jingles) are a live
  // deployment: rebuild the current mode in the background immediately.
  try {
    const fp = await fingerprint()
    if (!state.lastFingerprint) {
      state.lastFingerprint = fp
    } else if (fp !== state.lastFingerprint) {
      state.lastFingerprint = fp
      if (!state.rebuilding) {
        void buildPending(state.active?.mode ?? modeAt(now), true)
      } else {
        state.rebuildQueued = true
      }
    }
  } catch {
    /* ignore transient stat errors */
  }

  const boundary = nextModeBoundary(now)
  const desiredMode = modeAt(now)

  // A local-time mode boundary (00:00 / 06:00) ends the current cycle even if
  // it has tracks left. Try to have the next mode ready beforehand.
  if (state.active && state.active.mode !== desiredMode) {
    if (state.pending && state.pending.mode === desiredMode) {
      await promotePending()
    } else if (!state.rebuilding) {
      // Keep the old cycle on air until the new-mode cycle is genuinely ready
      // (or its files run out and the placeholder takes over). This leaves the
      // other cycle untouched and avoids showing a placeholder that is not on
      // air yet.
      void buildPending(desiredMode, false)
    }
    return
  }

  // Prebuild the next cycle shortly before it is needed so the normal handoff
  // has no placeholder at all.
  if (state.active) {
    const remaining = state.active.endAt - now
    if (remaining <= 90_000 && remaining > -5_000 && !state.pending && !state.rebuilding) {
      const nextMode = state.active.endAt >= boundary ? modeAt(boundary + 1000) : state.active.mode
      void buildPending(nextMode, false)
    }
  }

  // Cycle end.
  if (state.active && now >= state.active.endAt) {
    if (state.pending) {
      await promotePending()
    } else {
      if (!state.placeholderActive) {
        state.placeholderActive = true
        state.placeholderStart = now
        console.log('radio: cycle ended before rebuild finished - playing placeholder')
      }
      if (!state.rebuilding) {
        void buildPending(modeAt(now), false)
      }
    }
  }

  // If a pending cycle was prepared for the current time but we were already
  // in placeholder, deploy as soon as it is ready.
  if (state.placeholderActive && state.pending) {
    await promotePending()
  }

  void refreshSstv(false)
}

export function startRadioScheduler(root: string, db: DatabaseSync | null): void {
  rootRef = root
  dbRef = db
  if (timer) return
  state.startedAt = Date.now()
  state.active = null
  state.pending = null
  state.placeholderActive = false
  state.lastFingerprint = ''
  state.lastSstvAt = 0
  // Build the first cycle synchronously so the stream has a real linear
  // programme as soon as the API answers.
  void (async () => {
    try {
      state.lastFingerprint = await fingerprint()
      const mode = modeAt()
      const plan = await buildLinearSchedule(root, db, mode, Date.now(), ++state.nonce)
      const published = retimePlan(plan, Date.now())
      await publish(published, false)
      console.log(`radio: initial ${published.mode} cycle ready (${published.entries.length} entries)`)
      await refreshSstv(true)
    } catch (err) {
      console.error('radio: initial linear schedule failed', err)
    }
  })()
  timer = setInterval(() => {
    void tick().catch((err) => console.error('radio: scheduler tick failed', err))
  }, 2_000)
  timer.unref?.()
}

export function requestRadioRebuild(root: string, db: DatabaseSync | null, opts: { live?: boolean } = {}): void {
  if (!rootRef) {
    rootRef = root
    dbRef = db
  }
  const mode = state.active?.mode ?? modeAt()
  if (state.rebuilding) {
    state.rebuildQueued = true
    return
  }
  void buildPending(mode, opts.live !== false)
}

export type RadioRuntimeState = {
  active: RadioSchedulePlan | null
  pending: RadioSchedulePlan | null
  rebuilding: boolean
  placeholderActive: boolean
  placeholderStart: number
  mode: RadioMode
  placeholder: RadioScheduleEntry | null
}

export function getRadioRuntimeState(): RadioRuntimeState {
  const now = Date.now()
  const mode = state.active?.mode ?? modeAt(now)
  const placeholder =
    state.placeholderActive || !state.active
      ? placeholderEntry(state.placeholderStart || now)
      : null
  return {
    active: state.active,
    pending: state.pending,
    rebuilding: state.rebuilding,
    placeholderActive: state.placeholderActive || !state.active,
    placeholderStart: state.placeholderStart,
    mode,
    placeholder,
  }
}

/** Find the schedule entry currently on air (or nearest match by title). */
export function findScheduleEntry(now = Date.now()): RadioScheduleEntry | null {
  const rt = getRadioRuntimeState()
  if (rt.placeholderActive || !rt.active) return rt.placeholder
  const { entries } = rt.active
  const current = entries.find((e) => now >= e.startAt && now < e.endAt)
  if (current) return current
  // Clock may have drifted slightly past the final entry while liquidsoap
  // still finishes it; keep the last entry for a short grace window.
  const last = entries[entries.length - 1]
  if (last && now < last.endAt + 15_000) return last
  return null
}

export function findScheduleEntryByTitle(title: string, now = Date.now()): RadioScheduleEntry | null {
  const rt = getRadioRuntimeState()
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ')
  const matches = (entry: RadioScheduleEntry) => {
    const candidates = [
      entry.title,
      `${entry.artist} - ${entry.title}`,
    ].map((v) => v.trim().toLowerCase().replace(/\s+/g, ' '))
    return candidates.some((c) => c === key || key.endsWith(` - ${c}`) || key.endsWith(c))
  }
  if (rt.placeholderActive || !rt.active) {
    if (key.includes('night transmission 01')) return rt.placeholder
    return null
  }
  const found = rt.active.entries.filter(matches)
  if (found.length === 0) return null
  if (found.length === 1) return found[0]
  // Prefer the occurrence closest to the current clock.
  return found.reduce((best, entry) =>
    Math.abs(entry.startAt - now) < Math.abs(best.startAt - now) ? entry : best,
  )
}

export function scheduleUpcoming(now = Date.now(), count = 5): RadioScheduleEntry[] {
  const rt = getRadioRuntimeState()
  if (rt.placeholderActive || !rt.active) {
    const placeholder = rt.placeholder ?? placeholderEntry(now)
    return Array.from({ length: 1 }, () => placeholder)
  }
  const tracks = rt.active.entries.filter((e) => e.endAt > now)
  if (tracks.length > 0) return tracks.slice(0, count)
  // Cycle about to end: show the pending cycle's opening entries if ready.
  if (rt.pending) return rt.pending.entries.slice(0, count)
  return []
}

/** Next entries after a specific on-air entry in the real linear schedule. */
export function scheduleAfter(entry: RadioScheduleEntry | null, count = 5): RadioScheduleEntry[] {
  const rt = getRadioRuntimeState()
  if (!entry) return scheduleUpcoming(Date.now(), count)
  if (entry.kind === 'voice' && entry.bucket === 'placeholder') {
    return rt.pending ? rt.pending.entries.slice(0, count) : [entry]
  }
  if (!rt.active) return []
  const index = rt.active.entries.findIndex((e) => e.id === entry.id)
  if (index < 0) return []
  const next = rt.active.entries.slice(index + 1, index + 1 + count)
  if (next.length < count && rt.pending) {
    next.push(...rt.pending.entries.slice(0, count - next.length))
  }
  return next
}
