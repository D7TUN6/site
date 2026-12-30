import type { ServerProject } from '../../../shared/project-model'

async function api<T = unknown>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error((body as { error?: string })?.error || `Request failed: ${res.status}`)
  }
  return res.json() as Promise<T>
}

export async function getAdminProjects(): Promise<{ projects: ServerProject[] }> {
  const data = await api<{ projects?: ServerProject[] }>('/api/admin/projects')
  return { projects: data.projects ?? [] }
}

export async function getAdminProject(slug: string): Promise<{
  project: ServerProject
  content: string
  source?: string
} | null> {
  try {
    const data = await api<{ project?: ServerProject; content?: string; source?: string }>(
      `/api/admin/projects/${encodeURIComponent(slug)}`,
    )
    if (!data.project) return null
    return { project: data.project, content: data.content ?? '', source: data.source }
  } catch {
    return null
  }
}

export async function saveAdminProject(
  slug: string,
  project: ServerProject,
): Promise<{ project: ServerProject; content: string }> {
  const data = await api<{ project: ServerProject; content: string }>(
    `/api/admin/projects/${encodeURIComponent(slug)}`,
    { method: 'PUT', body: JSON.stringify({ en: { project } }) },
  )
  return data
}

export async function saveAdminProjectRaw(slug: string, content: string): Promise<{ project: ServerProject; content: string }> {
  const data = await api<{ project: ServerProject; content: string }>(
    `/api/admin/projects/${encodeURIComponent(slug)}`,
    { method: 'PUT', body: JSON.stringify({ en: { content } }) },
  )
  return data
}
