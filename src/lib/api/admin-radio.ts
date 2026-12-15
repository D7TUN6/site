import { apiFetchJson } from '@/lib/api/http'

export type AdminRadioJingle = {
  id: number
  slug: string
  text: string
  enabled: boolean
  variant: string
  speed: number
  pitch: number
  throat: number
  mouth: number
  fileName: string
  createdAt: number
  updatedAt: number
}

export type AdminRadioStats = {
  trackKey: string
  title: string
  album: string
  plays: number
  likes: number
  lastPlayedAt: number | null
}

export type AdminRadioAnalyzeState = {
  running: boolean
  startedAt: number | null
  error: string | null
  output: string
}

export type AdminRadioData = {
  ok: boolean
  tracks: string[]
  schedule: Array<{ day: string; start: string; end: string; label: string }>
  jingles: AdminRadioJingle[]
  analysis: { generatedAt: string | null; analysed: number; buckets: Record<string, number> }
  analyze: AdminRadioAnalyzeState
  buckets: { heavy: number; deep: number; night: number; rejected: number }
  stats: AdminRadioStats[]
}

export type AdminRadioJingleInput = {
  text: string
  slug?: string
  variant?: string
  speed?: number
  pitch?: number
  throat?: number
  mouth?: number
  enabled?: boolean
}

export function getAdminRadio() {
  return apiFetchJson<AdminRadioData>('/api/admin/radio')
}

export function updateAdminRadioSchedule(schedule: Array<{ day: string; start: string; end: string; label: string }>) {
  return apiFetchJson<{ ok: boolean }>('/api/admin/radio/schedule', {
    method: 'POST',
    body: JSON.stringify({ schedule }),
  })
}

export function rebuildAdminRadio() {
  return apiFetchJson<{ ok: boolean; heavy: number; deep: number; night: number; jingles: number; rejected: number }>(
    '/api/admin/radio/rebuild',
    { method: 'POST', body: JSON.stringify({}) },
  )
}

// Legacy alias kept for anything that still calls the old name.
export function regenerateAdminRadioStream() {
  return apiFetchJson<{ ok: boolean }>('/api/admin/radio/regenerate-stream', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function createAdminRadioJingle(input: AdminRadioJingleInput) {
  return apiFetchJson<{ ok: boolean; jingle: AdminRadioJingle }>('/api/admin/radio/jingles', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function updateAdminRadioJingle(id: number, input: Partial<AdminRadioJingleInput>) {
  return apiFetchJson<{ ok: boolean; jingle: AdminRadioJingle }>(`/api/admin/radio/jingles/${id}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}

export function regenerateAdminRadioJingle(id: number) {
  return apiFetchJson<{ ok: boolean }>(`/api/admin/radio/jingles/${id}/regenerate`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function deleteAdminRadioJingle(id: number) {
  return apiFetchJson<{ ok: boolean }>(`/api/admin/radio/jingles/${id}`, {
    method: 'DELETE',
  })
}

export function startAdminRadioAnalysis() {
  return apiFetchJson<{ ok: boolean; analyze: AdminRadioAnalyzeState }>('/api/admin/radio/analyze', {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function getAdminRadioAnalysis() {
  return apiFetchJson<{ ok: boolean; analyze: AdminRadioAnalyzeState }>('/api/admin/radio/analyze')
}

export function getAdminRadioStats() {
  return apiFetchJson<{ ok: boolean; stats: AdminRadioStats[] }>('/api/admin/radio/stats')
}
