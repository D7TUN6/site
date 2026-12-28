import type { ContentPage } from '../../../shared/content-model'

export interface AdminContentArticle {
  slug: string
  title: string
  excerpt: string
  publishedAt: string
  content: string
}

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

export async function getAdminContentList(type: 'news' | 'blog'): Promise<{ en: AdminContentArticle[] }> {
  const data = await api<{ en: AdminContentArticle[] }>(`/api/admin/content/${type}`)
  return { en: data.en ?? [] }
}

export async function getAdminContentArticle(
  type: 'news' | 'blog',
  slug: string,
): Promise<{ en: AdminContentArticle | null }> {
  const data = await api<{ en: AdminContentArticle | null }>(
    `/api/admin/content/${type}/${encodeURIComponent(slug)}`,
  )
  return { en: data.en ?? null }
}

export async function createAdminContentArticle(
  type: 'news' | 'blog',
  data: { en: Partial<AdminContentArticle> & { slug: string; title: string } },
): Promise<{ ok: boolean; slug: string }> {
  return api<{ ok: boolean; slug: string }>(`/api/admin/content/${type}`, {
    method: 'POST',
    body: JSON.stringify(data),
  })
}

export async function updateAdminContentArticle(
  type: 'news' | 'blog',
  slug: string,
  data: { en: Partial<AdminContentArticle> },
): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/api/admin/content/${type}/${encodeURIComponent(slug)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  })
}

export async function deleteAdminContentArticle(type: 'news' | 'blog', slug: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/api/admin/content/${type}/${encodeURIComponent(slug)}`, { method: 'DELETE' })
}

export type AdminContentPageResponse = {
  content: string
  page: ContentPage
  source?: string
}

export async function getAdminContentPage(pageKey: string): Promise<{ en: AdminContentPageResponse | null }> {
  const data = await api<{ en: AdminContentPageResponse | null }>(
    `/api/admin/content/pages/${encodeURIComponent(pageKey)}`,
  )
  return { en: data.en ?? null }
}

export async function saveAdminContentPage(
  pageKey: string,
  page: ContentPage,
): Promise<{ ok: boolean; page: ContentPage; content: string }> {
  return api<{ ok: boolean; page: ContentPage; content: string }>(
    `/api/admin/content/pages/${encodeURIComponent(pageKey)}`,
    { method: 'PUT', body: JSON.stringify({ en: { page } }) },
  )
}

export async function saveAdminContentPageRaw(
  pageKey: string,
  content: string,
): Promise<{ ok: boolean; page: ContentPage; content: string }> {
  return api<{ ok: boolean; page: ContentPage; content: string }>(
    `/api/admin/content/pages/${encodeURIComponent(pageKey)}`,
    { method: 'PUT', body: JSON.stringify({ en: { content } }) },
  )
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

export async function uploadAdminContentMedia(file: File): Promise<{ ok: boolean; url: string; filename: string }> {
  const dataUrl = await readFileAsDataUrl(file)
  return api<{ ok: boolean; url: string; filename: string }>('/api/admin/content/media', {
    method: 'POST',
    body: JSON.stringify({ name: file.name, dataUrl }),
  })
}
