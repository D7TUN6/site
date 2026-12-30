import { createMemo, createSignal, onMount, type Accessor } from 'solid-js'
import { parseProjectMdx, type ServerProject } from '../../shared/project-model'

const seedModules = import.meta.glob('../../content/projects/*.mdx', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

const seeds: Record<string, ServerProject> = {}
for (const [file, raw] of Object.entries(seedModules)) {
  const slug = file.split('/').pop()!.replace(/\.mdx$/, '')
  seeds[slug] = { ...parseProjectMdx(raw, slug), slug }
}

function sortProjects(list: ServerProject[]): ServerProject[] {
  return [...list].sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
}

const [projects, setProjects] = createSignal<ServerProject[]>(sortProjects(Object.values(seeds)))
let lastLoaded = 0
let inflight: Promise<void> | null = null

export async function refreshProjects(force = false): Promise<void> {
  if (!force && lastLoaded > 0 && Date.now() - lastLoaded < 1500) return
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const res = await fetch('/api/projects', {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      if (!res.ok) return
      const data = (await res.json()) as { ok?: boolean; projects?: ServerProject[] }
      if (!data?.ok || !Array.isArray(data.projects)) return
      const list = data.projects
        .filter((p): p is ServerProject => Boolean(p && typeof p.slug === 'string' && p.slug))
        .map((p) => ({ ...p, slug: p.slug || '' }))
      setProjects(sortProjects(list.length > 0 ? list : Object.values(seeds)))
      lastLoaded = Date.now()
    } catch {
      // keep the baked seeds when the API is unreachable
    } finally {
      inflight = null
    }
  })()
  return inflight
}

export function getSeedProject(slug: string): ServerProject | null {
  return seeds[slug] ?? null
}

export function findProject(slug: string): ServerProject | null {
  return projects().find((project) => project.slug === slug) ?? seeds[slug] ?? null
}

export function getSeedProjects(): ServerProject[] {
  return sortProjects(Object.values(seeds))
}

export function useProjects(): Accessor<ServerProject[]> {
  onMount(() => {
    void refreshProjects()
  })
  return projects
}

export function useProject(slugInput: string | (() => string)): Accessor<ServerProject | null> {
  const slug = createMemo(() => (typeof slugInput === 'function' ? slugInput() : slugInput))
  onMount(() => {
    void refreshProjects()
  })
  return createMemo(() => {
    const current = slug()
    return projects().find((project) => project.slug === current) ?? seeds[current] ?? null
  })
}
