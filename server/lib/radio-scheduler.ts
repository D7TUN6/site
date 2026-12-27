import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { listJingles } from './radio-stats.js'
import {
  buildLinearSchedule,
  buildSstvPlan,
  loadRadioCatalog,
  placeholderEntry,
  readSchedulePlan,
  renderSstv,
  writeActiveCyclePlaylist,
  writeScheduleJson,
  writeSchedulePlan,
  type RadioCatalog,
  type RadioMode,
  type RadioScheduleEntry,
  type RadioSchedulePlan,
} from './radio-programming.js'

type SchedulerState = {
  /** Newest scheduled plan. Its startAt may be slightly in the future while
   * liquidsoap finishes the previous entry before watch-reloading it. */
  active: RadioSchedulePlan | null
  /** Previous plan, truncated at the handover point, kept briefly so the
   * entry still finishing on air keeps its metadata/upcoming. */
  previous: RadioSchedulePlan | null
  pending: RadioSchedulePlan | null
  pendingLive: boolean
  rebuilding: boolean
  placeholderActive: boolean
  placeholderStart: number
  lastFingerprint: string
  lastSstvAt: number
  sstvRunning: boolean
  nonce: number
  rebuildQueued: boolean
  rebuildQueuedLive: boolean
  publishing: boolean
  lastEmptyBuildAt: number
  startedAt: number
}

const state: SchedulerState = {
  active: null,
  previous: null,
  pending: null,
  pendingLive: false,
  rebuilding: false,
  placeholderActive: false,
  placeholderStart: 0,
  lastFingerprint: '',
  lastSstvAt: 0,
  sstvRunning: false,
  nonce: 0,
  rebuildQueued: false,
  rebuildQueuedLive: false,
  publishing: false,
  lastEmptyBuildAt: 0,
  startedAt: 0,
}

let timer: ReturnType<typeof setInterval> | null = null
let tickRunning = false
let rootRef = ''
let dbRef: DatabaseSync | null = null

const MANIFEST_FILES = [
  'release-manifest.json',
  'analogue-manifest.json',
  'exethyl-manifest.json',
  'unreleases-manifest.json',
  'radio-analysis.json',
]

// Liquidsoap mirrors the cycle playlist every 2s. Publishing a replacement
// playlist at least this long before the current entry ends lets it arrive
// before the next entry starts, even when the handover is mid-cycle.
const MIN_TRANSITION_LEAD_MS = 6_000
// Prebuild the next cycle/mode well before the handover so no placeholder is
// needed during normal zero-downtime transitions.
const PREBUILD_LEAD_MS = 120_000
// While the catalog has no playable media (e.g. during a restore) keep the
// placeholder on air and retry occasionally instead of publishing an empty
// cycle or spinning every second.
const EMPTY_RETRY_MS = 5_000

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
  let cursor = Math.round(startAt)
  const entries = plan.entries.map((entry) => {
    const duration = Math.max(1, entry.duration)
    const endAt = Math.round(cursor + duration * 1000)
    const next: RadioScheduleEntry = {
      ...entry,
      startAt: cursor,
      endAt,
      startLocal: localIso(cursor),
    }
    cursor = endAt
    return next
  })
  return { ...plan, startAt: Math.round(startAt), endAt: cursor, generatedAt: new Date().toISOString(), entries }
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
    const dayPlan = state.active?.mode === 'day' ? state.active : state.previous?.mode === 'day' ? state.previous : state.pending?.mode === 'day' ? state.pending : null
    const nightPlan = state.active?.mode === 'night' ? state.active : state.previous?.mode === 'night' ? state.previous : state.pending?.mode === 'night' ? state.pending : null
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

function onAirPlan(now: number): RadioSchedulePlan | null {
  if (state.placeholderActive) return null
  if (state.active && now < state.active.startAt && state.previous) return state.previous
  return state.active
}

function planTransitioning(now: number): boolean {
  return Boolean(state.active && state.previous && now < state.active.startAt)
}

function currentEntryAt(plan: RadioSchedulePlan | null, now: number): RadioScheduleEntry | null {
  if (!plan) return null
  return plan.entries.find((e) => now >= e.startAt && now < e.endAt) ?? null
}

async function publish(plan: RadioSchedulePlan, placeholderActive: boolean): Promise<void> {
  const old = state.active
  if (old && old.endAt + 2_000 >= plan.startAt) {
    // Keep only the old entries that have started before the handover. The
    // still-airing one is last; later old entries are skipped by liquidsoap
    // when the replacement playlist arrives.
    const entries = old.entries.filter((e) => e.startAt < plan.startAt)
    state.previous =
      entries.length > 0
        ? { ...old, entries, endAt: entries[entries.length - 1].endAt }
        : null
  } else {
    state.previous = null
  }
  state.active = plan
  state.placeholderActive = placeholderActive
  if (placeholderActive) state.placeholderStart = Date.now()
  await writeSchedulePlan(rootRef, plan, true)
}

async function readPersistedActivePlan(root: string, now: number): Promise<RadioSchedulePlan | null> {
  const plans = await Promise.all([readSchedulePlan(root, 'day'), readSchedulePlan(root, 'night')])
  const valid = plans.filter(
    (plan): plan is RadioSchedulePlan =>
      Boolean(
        plan &&
          Array.isArray(plan.entries) &&
          plan.entries.length > 0 &&
          Number.isFinite(plan.startAt) &&
          Number.isFinite(plan.endAt),
      ),
  )
  return valid.find((plan) => now >= plan.startAt && now < plan.endAt) ?? null
}

async function buildPending(mode: RadioMode, promoteOnFinish: boolean, refreshSstvAfterPublish = true): Promise<void> {
  if (state.rebuilding) {
    state.rebuildQueued = true
    state.rebuildQueuedLive = state.rebuildQueuedLive || promoteOnFinish
    return
  }
  state.rebuilding = true
  const started = Date.now()
  const startedFp = await fingerprint().catch(() => '')
  try {
    const plan = await buildLinearSchedule(rootRef, dbRef, mode, started, ++state.nonce)
    if (plan.entries.length === 0) {
      state.lastEmptyBuildAt = Date.now()
      if (!state.active || state.placeholderActive) {
        state.placeholderActive = true
        if (!state.placeholderStart) state.placeholderStart = Date.now()
      }
      console.error(`radio: ${mode} cycle has no playable entries; keeping placeholder until media is available`)
      return
    }
    state.lastEmptyBuildAt = 0
    const now = Date.now()
    if (state.placeholderActive || !state.active) {
      const published = retimePlan(plan, now)
      await publish(published, false)
      console.log(`radio: deployed ${published.mode} cycle ${published.cycleId} (${published.entries.length} entries)`)
    } else {
      state.pending = plan
      state.pendingLive = promoteOnFinish
      console.log(
        promoteOnFinish
          ? `radio: live rebuild ${mode} cycle ${plan.cycleId} queued for next entry boundary`
          : `radio: prepared ${mode} cycle ${plan.cycleId} for next boundary`,
      )
    }
    state.lastFingerprint = startedFp
    if (refreshSstvAfterPublish) void refreshSstv(true)
  } catch (err) {
    state.lastEmptyBuildAt = Date.now()
    console.error(`radio: cycle rebuild (${mode}) failed`, err)
  } finally {
    state.rebuilding = false
    const queued = state.rebuildQueued
    const queuedLive = state.rebuildQueuedLive
    state.rebuildQueued = false
    state.rebuildQueuedLive = false
    if (queued) {
      const modeNow = state.active?.mode ?? modeAt()
      void buildPending(modeNow, queuedLive)
    }
  }
}

function findFollowUpEntries(entry: RadioScheduleEntry, count: number): RadioScheduleEntry[] {
  if (state.previous) {
    const index = state.previous.entries.findIndex((e) => e.id === entry.id)
    if (index >= 0) {
      if (index === state.previous.entries.length - 1 && state.active) {
        // Previous plan ended (or was truncated) here; liquidsoap's next
        // queued audio comes from the newly published cycle.
        return state.active.entries.slice(0, count)
      }
      return state.previous.entries.slice(index + 1, index + 1 + count)
    }
  }
  if (state.active) {
    const index = state.active.entries.findIndex((e) => e.id === entry.id)
    if (index >= 0) {
      const next = state.active.entries.slice(index + 1, index + 1 + count)
      if (next.length < count && state.pending) {
        next.push(...state.pending.entries.slice(0, count - next.length))
      }
      return next
    }
  }
  return []
}

/**
 * Move a prepared plan onto the air at the end of the current entry. The
 * replacement playlist is written early; liquidsoap keeps playing the current
 * track and starts entry 1 of the new plan exactly when it finishes.
 */
async function tryPromotePending(now: number): Promise<boolean> {
  if (!state.pending || state.publishing) return false
  if (planTransitioning(now)) return false
  const pending = state.pending

  if (state.placeholderActive || !state.active) {
    state.publishing = true
    try {
      state.pending = null
      state.pendingLive = false
      const published = retimePlan(pending, Date.now())
      await publish(published, false)
      state.lastSstvAt = 0
      void refreshSstv(true)
      console.log(`radio: deployed ${published.mode} cycle ${published.cycleId} from placeholder`)
      return true
    } finally {
      state.publishing = false
    }
  }

  const nowTs = Date.now()
  const onAir = onAirPlan(nowTs)
  if (!onAir) return false
  const current = currentEntryAt(onAir, nowTs)
  if (!current) return false

  const desiredMode = modeAt(nowTs)
  const lastEntry = onAir.entries[onAir.entries.length - 1]
  const modeChange = !state.pendingLive && pending.mode === desiredMode && onAir.mode !== desiredMode
  const liveRebuild = state.pendingLive
  const naturalEnd = !state.pendingLive && pending.mode === onAir.mode && current.id === lastEntry?.id
  if (!modeChange && !liveRebuild && !naturalEnd) return false

  const boundary = current.endAt
  if (boundary - nowTs < MIN_TRANSITION_LEAD_MS) return false

  state.publishing = true
  try {
    state.pending = null
    state.pendingLive = false
    const published = retimePlan(pending, boundary)
    await publish(published, false)
    state.lastSstvAt = 0
    void refreshSstv(true)
    console.log(
      `radio: ${modeChange ? 'mode handover' : liveRebuild ? 'live rebuild' : 'cycle handover'} -> ${published.mode} cycle ${published.cycleId}`,
    )
    return true
  } finally {
    state.publishing = false
  }
}

async function tick(): Promise<void> {
  if (!rootRef || tickRunning) return
  tickRunning = true
  try {
    const now = Date.now()

    // Catalog changes (new manifests, analysis, enabled jingles) are queued
    // for the next entry boundary so the current track is never cut off.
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
          state.rebuildQueuedLive = true
        }
      }
    } catch {
      /* ignore transient stat errors */
    }

    if (planTransitioning(now)) {
      void refreshSstv(false)
      return
    }

    const boundary = nextModeBoundary(now)
    const desiredMode = modeAt(now)
    const onAir = onAirPlan(now)

    // Discard a stale prebuilt plan for a mode that is no longer wanted.
    if (state.pending && !state.pendingLive && onAir && onAir.mode !== desiredMode && state.pending.mode !== desiredMode) {
      state.pending = null
    }

    // Prebuild near a mode boundary or the end of the active cycle.
    if (!state.pending && !state.rebuilding && state.active) {
      const activeRemaining = state.active.endAt - now
      const boundaryRemaining = boundary - now
      if (state.active.startAt <= now && activeRemaining <= PREBUILD_LEAD_MS && activeRemaining > -5_000) {
        const nextMode = state.active.endAt >= boundary ? modeAt(boundary + 1000) : state.active.mode
        if (!onAir || onAir.mode === nextMode || onAir.mode !== desiredMode) {
          void buildPending(nextMode, false)
        }
      } else if (onAir && boundaryRemaining <= PREBUILD_LEAD_MS && modeAt(boundary + 1000) !== onAir.mode) {
        void buildPending(modeAt(boundary + 1000), false)
      }
    }

    // A pending plan for the current desired mode / live rebuild is promoted
    // at the next entry boundary; natural cycle changes wait for the last entry.
    if (onAir && onAir.mode !== desiredMode) {
      if (!state.pending && !state.rebuilding) {
        void buildPending(desiredMode, false)
      } else if (!state.pending && state.rebuilding) {
        state.rebuildQueued = true
      }
    }
    await tryPromotePending(now)

    // Cycle exhausted before a replacement was promoted: fall back to the
    // placeholder already configured in liquidsoap, then recover on the next
    // prepared cycle as soon as it exists.
    const activeEnded = state.active && now >= state.active.endAt
    if (activeEnded && !state.placeholderActive) {
      state.placeholderActive = true
      state.placeholderStart = now
      console.log('radio: cycle ended before rebuild finished - playing placeholder')
      if (!state.rebuilding && !state.pending) {
        void buildPending(modeAt(now), false)
      }
    }
    if (state.placeholderActive && state.pending) {
      await tryPromotePending(Date.now())
    }

    if (
      (state.placeholderActive || !state.active) &&
      !state.pending &&
      !state.rebuilding &&
      now - state.lastEmptyBuildAt >= EMPTY_RETRY_MS
    ) {
      void buildPending(desiredMode, true)
    }

    // Old plan is only needed while the previous entry can still be on air.
    if (state.previous && state.active && state.active.startAt <= now && now - state.active.startAt > 5 * 60_000) {
      state.previous = null
    }

    void refreshSstv(false)
  } finally {
    tickRunning = false
  }
}

export function startRadioScheduler(root: string, db: DatabaseSync | null): void {
  rootRef = root
  dbRef = db
  if (timer) return
  state.startedAt = Date.now()
  state.active = null
  state.previous = null
  state.pending = null
  state.pendingLive = false
  state.placeholderActive = false
  state.lastFingerprint = ''
  // ensureRadioAssets() has just rendered the opening SSTV cards before the
  // router starts; do not immediately re-render them over the same directory
  // while liquidsoap is opening its first playlist.
  state.lastSstvAt = Date.now()
  state.lastEmptyBuildAt = 0
  // Resume the persisted cycle when it still covers the current time so a web
  // deploy or reboot does not replace the playlist liquidsoap is already
  // playing. Only build a fresh cycle when no valid saved plan exists.
  void (async () => {
    try {
      state.lastFingerprint = await fingerprint()
      const now = Date.now()
      const resumed = await readPersistedActivePlan(root, now)
      if (resumed) {
        state.active = resumed
        state.placeholderActive = false
        await writeActiveCyclePlaylist(root, resumed)
        console.log(
          `radio: resumed ${resumed.mode} cycle ${resumed.cycleId} (${resumed.entries.length} entries)`,
        )
        return
      }
      await buildPending(modeAt(now), false, false)
    } catch (err) {
      state.lastEmptyBuildAt = Date.now()
      console.error('radio: initial linear schedule failed', err)
    }
  })()
  timer = setInterval(() => {
    void tick().catch((err) => console.error('radio: scheduler tick failed', err))
  }, 1_000)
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
    state.rebuildQueuedLive = state.rebuildQueuedLive || opts.live !== false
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
  const plan = onAirPlan(now)
  const mode = plan?.mode ?? modeAt(now)
  const placeholder =
    state.placeholderActive || !plan
      ? placeholderEntry(state.placeholderStart || now)
      : null
  return {
    active: plan,
    pending: state.pending,
    rebuilding: state.rebuilding,
    placeholderActive: state.placeholderActive || !plan,
    placeholderStart: state.placeholderStart,
    mode,
    placeholder,
  }
}


function shiftPlan(plan: RadioSchedulePlan, delta: number): RadioSchedulePlan {
  const entries = plan.entries.map((entry) => {
    const startAt = entry.startAt + delta
    const endAt = entry.endAt + delta
    return { ...entry, startAt, endAt, startLocal: localIso(startAt) }
  })
  return {
    ...plan,
    startAt: plan.startAt + delta,
    endAt: plan.endAt + delta,
    generatedAt: new Date().toISOString(),
    entries,
  }
}

/**
 * Align the published timeline with the moment liquidsoap actually starts an
 * entry. Icecast metadata changes on the real audio timeline, so observing a
 * title transition at `observedAt` gives the true start of the matched entry.
 * Shifting the in-memory/json plan does not require reloading liquidsoap (the
 * playlist carries durations/metadata only). This absorbs both slow container
 * startup and the rolling-deploy window where liquidsoap briefly plays the
 * previous allocation's cycle before the fresh one is synced.
 */
export function alignScheduleEntryStart(
  entryId: string,
  observedAt: number,
  opts: { maxShiftMs?: number } = {},
): RadioScheduleEntry | null {
  if (!entryId) return null
  const activeEntry = state.active?.entries.find((e) => e.id === entryId) ?? null
  const previousEntry = state.previous?.entries.find((e) => e.id === entryId) ?? null
  const entry = activeEntry ?? previousEntry
  if (!entry) return null
  const delta = Math.round(observedAt) - entry.startAt
  // Small offsets are Icecast metadata polling jitter, not a real timeline
  // shift; ignore them so repeated corrections cannot accumulate drift.
  if (Math.abs(delta) < 3_000) return entry
  // Mid-cycle metadata transitions only need a small correction. A fresh
  // Icecast source after a liquidsoap restart legitimately starts the saved
  // cycle over from entry 0, so that first observation may be hours away and
  // callers pass a wider bound.
  if (Math.abs(delta) > (opts.maxShiftMs ?? 15 * 60_000)) return entry

  if (state.active) state.active = shiftPlan(state.active, delta)
  if (state.previous) state.previous = shiftPlan(state.previous, delta)
  const updated =
    state.active?.entries.find((e) => e.id === entryId) ??
    state.previous?.entries.find((e) => e.id === entryId) ??
    null
  if (rootRef && state.active) void writeScheduleJson(rootRef, state.active).catch(() => {})
  console.log(
    `radio: aligned ${activeEntry ? 'active' : 'previous'} entry ${entryId} to air time (${Math.round(delta / 1000)}s shift)`,
  )
  return updated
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

export function findScheduleEntryById(id: string | null): RadioScheduleEntry | null {
  if (!id) return null
  if (state.active) {
    const hit = state.active.entries.find((e) => e.id === id)
    if (hit) return hit
  }
  if (state.previous) {
    const hit = state.previous.entries.find((e) => e.id === id)
    if (hit) return hit
  }
  return null
}

function entryMatchesTitle(entry: RadioScheduleEntry, key: string): boolean {
  const candidates = [entry.title, `${entry.artist} - ${entry.title}`].map((v) =>
    v.trim().toLowerCase().replace(/\s+/g, ' '),
  )
  return candidates.some((c) => c === key || key.endsWith(` - ${c}`))
}

export function findScheduleEntryByTitle(
  title: string,
  now = Date.now(),
  afterEntryId: string | null = null,
): RadioScheduleEntry | null {
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!key) return null
  const rt = getRadioRuntimeState()
  if (rt.placeholderActive || (!state.active && !state.previous)) {
    if (key.includes('night transmission 01')) return rt.placeholder
    return null
  }

  // Prefer the next entry in the real linear order when we know the previous
  // airing. This disambiguates repeated titles (idents, same-named tracks) and
  // keeps next-up accurate even if wall clocks drift a few seconds.
  if (afterEntryId) {
    let source: RadioSchedulePlan | null = null
    let index = -1
    if (state.active) {
      index = state.active.entries.findIndex((e) => e.id === afterEntryId)
      if (index >= 0) source = state.active
    }
    if (!source && state.previous) {
      index = state.previous.entries.findIndex((e) => e.id === afterEntryId)
      if (index >= 0) source = state.previous
    }
    if (source && index >= 0) {
      let continuation: RadioScheduleEntry[]
      if (source === state.previous && index === source.entries.length - 1 && state.active) {
        continuation = state.active.entries
      } else {
        continuation = source.entries.slice(index + 1)
      }
      const next = continuation.find((entry) => entryMatchesTitle(entry, key))
      if (next) return next
    }
  }

  const candidates: RadioScheduleEntry[] = []
  if (state.active) candidates.push(...state.active.entries)
  if (state.previous) candidates.push(...state.previous.entries)
  const found = candidates.filter((entry) => entryMatchesTitle(entry, key))
  if (found.length === 0) return null
  if (found.length === 1) return found[0]
  const distance = (entry: RadioScheduleEntry): number => {
    if (now >= entry.startAt && now < entry.endAt) return 0
    return Math.abs(now - entry.startAt)
  }
  return found.reduce((best, entry) => (distance(entry) < distance(best) ? entry : best))
}

export function scheduleUpcoming(now = Date.now(), count = 5): RadioScheduleEntry[] {
  const rt = getRadioRuntimeState()
  if (rt.placeholderActive || !rt.active) {
    const placeholder = rt.placeholder ?? placeholderEntry(now)
    return Array.from({ length: 1 }, () => placeholder)
  }
  const entries = rt.active.entries.filter((e) => e.endAt > now)
  if (entries.length > 0) return entries.slice(0, count)
  if (rt.pending) return rt.pending.entries.slice(0, count)
  return []
}

/** Next entries after a specific on-air entry in the real linear schedule. */
export function scheduleAfter(entry: RadioScheduleEntry | null, count = 5): RadioScheduleEntry[] {
  if (!entry) return scheduleUpcoming(Date.now(), count)
  const rt = getRadioRuntimeState()
  if (entry.kind === 'voice' && entry.bucket === 'placeholder') {
    return rt.pending ? rt.pending.entries.slice(0, count) : [entry]
  }
  const next = findFollowUpEntries(entry, count)
  if (next.length === 0 && state.previous && state.previous.entries.some((e) => e.id === entry.id)) {
    // Last entry of a finished cycle and a new plan is already active.
    if (state.active) return state.active.entries.slice(0, count)
  }
  return next
}
