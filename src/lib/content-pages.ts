import { createStore } from 'solid-js/store'
import { createEffect, createMemo, onMount } from 'solid-js'
import {
  emptyContentPage,
  parseContentMdx,
  type ContentPage,
} from '../../shared/content-model'

const seedModules = import.meta.glob('../../content/pages/*.mdx', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

const seeds: Record<string, ContentPage> = {}
for (const [file, raw] of Object.entries(seedModules)) {
  const key = file.split('/').pop()!.replace(/\.mdx$/, '')
  seeds[key] = parseContentMdx(raw, key)
}

const [pages, setPages] = createStore<Record<string, ContentPage>>({ ...seeds })
const loaded = new Set<string>()
const inflight = new Map<string, Promise<void>>()

function storePage(key: string, page: ContentPage) {
  setPages(key, page)
}

export async function refreshPageContent(key: string): Promise<ContentPage | null> {
  try {
    const res = await fetch(`/api/content/pages/${encodeURIComponent(key)}`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    })
    if (!res.ok) return null
    const data = (await res.json()) as { ok?: boolean; page?: ContentPage }
    if (!data?.ok || !data.page) return null
    storePage(key, data.page)
    return data.page
  } catch {
    return null
  }
}

function loadOnce(key: string): Promise<void> {
  if (loaded.has(key)) return Promise.resolve()
  const existing = inflight.get(key)
  if (existing) return existing
  const req = refreshPageContent(key).then(() => {
    loaded.add(key)
    inflight.delete(key)
  })
  inflight.set(key, req)
  return req
}

/** Returns the live MDX-controlled page; seeds hydrate SSR/no-JS, API
 *  overrides from the persistent store replace them on mount. */
export function usePageContent(keyInput: string | (() => string)): () => ContentPage {
  const key = createMemo(() => (typeof keyInput === 'function' ? keyInput() : keyInput))
  onMount(() => {
    createEffect(() => {
      void loadOnce(key())
    })
  })
  return () => pages[key()] ?? seeds[key()] ?? emptyContentPage(key(), key())
}

export function getSeedPage(key: string): ContentPage {
  return seeds[key] ?? emptyContentPage(key, key)
}
