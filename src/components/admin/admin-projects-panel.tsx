import { For, Show, createEffect, createSignal, onMount } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  PROJECT_KINDS,
  parseProjectMdx,
  sanitizeProject,
  serializeProjectMdx,
  type ProjectKind,
  type ServerProject,
} from '../../../shared/project-model'
import { getAdminProject, getAdminProjects, saveAdminProject, saveAdminProjectRaw } from '@/lib/api/admin-projects'
import { uploadAdminContentMedia } from '@/lib/api/admin-content'
import { refreshProjects } from '@/lib/project-pages'
import { localized } from '@/lib/localize'
import { toErrorMessage } from '@/lib/async-state'

export function AdminProjectsPanel(props: { lang: Lang }) {
  const [projects, setProjects] = createSignal<ServerProject[]>([])
  const [selected, setSelected] = createSignal('')
  const [project, setProject] = createSignal<ServerProject | null>(null)
  const [raw, setRaw] = createSignal('')
  const [mode, setMode] = createSignal<'structured' | 'raw'>('structured')
  const [loading, setLoading] = createSignal(true)
  const [saving, setSaving] = createSignal(false)
  const [uploading, setUploading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [status, setStatus] = createSignal('')

  async function loadProject(slug: string) {
    if (!slug) return
    setLoading(true)
    setError(null)
    try {
      const data = await getAdminProject(slug)
      if (!data) throw new Error('Project not found')
      setProject(data.project)
      setRaw(data.content)
      setMode('structured')
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load project'))
    } finally {
      setLoading(false)
    }
  }

  async function reloadList() {
    setLoading(true)
    setError(null)
    try {
      const data = await getAdminProjects()
      setProjects(data.projects)
      const next = selected() || data.projects[0]?.slug || ''
      if (next) setSelected(next)
      else setLoading(false)
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load projects'))
      setLoading(false)
    }
  }

  onMount(() => {
    void reloadList()
  })

  createEffect(() => {
    const slug = selected()
    if (slug) void loadProject(slug)
  })

  const patch = <K extends keyof ServerProject>(key: K, value: ServerProject[K]) => {
    setProject((current) => (current ? { ...current, [key]: value } : current))
  }

  async function uploadImage(file: File) {
    setUploading(true)
    setError(null)
    try {
      const result = await uploadAdminContentMedia(file)
      patch('image', result.url)
    } catch (err) {
      setError(toErrorMessage(err, 'Image upload failed'))
    } finally {
      setUploading(false)
    }
  }

  async function save() {
    const slug = selected()
    const current = project()
    if (!slug || !current) return
    setSaving(true)
    setError(null)
    try {
      const result =
        mode() === 'raw'
          ? await saveAdminProjectRaw(slug, raw())
          : await saveAdminProject(slug, current)
      setProject(result.project)
      setRaw(result.content)
      setProjects((list) =>
        list
          .map((item) => (item.slug === result.project.slug ? result.project : item))
          .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)),
      )
      await refreshProjects(true)
      setStatus('saved // live on the site and in /api/projects')
      window.setTimeout(() => setStatus((value) => (value.startsWith('saved') ? '' : value)), 2800)
    } catch (err) {
      setError(toErrorMessage(err, 'Save failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section class="admin-content-editor admin-projects-panel">
      <Show when={error()}>
        <div class="confirm-overlay" onClick={() => setError(null)}>
          <div class="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <p class="confirm-text">{error()}</p>
            <div class="confirm-actions">
              <button class="shop-btn" onClick={() => setError(null)}>
                {localized(props.lang, 'ok', 'ок')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <div class="admin-projects-list" role="tablist" aria-label="projects">
        <For each={projects()}>
          {(item) => (
            <button
              type="button"
              role="tab"
              aria-selected={selected() === item.slug}
              class={`shop-btn ${selected() === item.slug ? 'is-active' : 'shop-btn-secondary'}`}
              onClick={() => setSelected(item.slug)}
            >
              {item.title}
            </button>
          )}
        </For>
      </div>

      <Show when={project()}>
        {(p) => (
          <>
            <div class="admin-content-head">
              <h3>{p().title}</h3>
              <div class="admin-content-actions">
                <button
                  type="button"
                  class={`shop-btn ${mode() === 'structured' ? 'is-active' : 'shop-btn-secondary'}`}
                  onClick={() => {
                    if (mode() === 'raw') {
                      const parsed = sanitizeProject(parseProjectMdx(raw(), selected()), selected())
                      setProject(parsed)
                      setRaw(serializeProjectMdx(parsed))
                    }
                    setMode('structured')
                  }}
                >
                  structured
                </button>
                <button
                  type="button"
                  class={`shop-btn ${mode() === 'raw' ? 'is-active' : 'shop-btn-secondary'}`}
                  onClick={() => {
                    if (mode() === 'structured' && project()) setRaw(serializeProjectMdx(project()!))
                    setMode('raw')
                  }}
                >
                  raw MDX
                </button>
                <button type="button" class="shop-btn" disabled={saving() || loading()} onClick={() => void save()}>
                  {saving() ? 'saving…' : localized(props.lang, 'save', 'save')}
                </button>
              </div>
            </div>
            <Show when={status()}>
              <p class="comment-hint">{status()}</p>
            </Show>

            <Show when={loading()}>
              <div class="release-download-spinner admin-spinner" />
            </Show>

            <Show when={!loading() && mode() === 'raw'}>
              <label class="form-field form-field-full">
                <span class="form-label">project MDX source (frontmatter + markdown body)</span>
                <textarea
                  class="form-textarea admin-mdx-area"
                  rows="22"
                  spellcheck={false}
                  value={raw()}
                  onInput={(e) => setRaw(e.currentTarget.value)}
                />
              </label>
            </Show>

            <Show when={!loading() && mode() === 'structured'}>
              <div class="admin-content-body admin-content-fields">
                <label class="form-field">
                  <span class="form-label">title</span>
                  <input
                    class="form-input"
                    value={p().title}
                    onInput={(e) => patch('title', e.currentTarget.value)}
                  />
                </label>
                <label class="form-field">
                  <span class="form-label">slug</span>
                  <input class="form-input" value={p().slug} disabled />
                </label>
                <label class="form-field form-field-full">
                  <span class="form-label">description</span>
                  <input
                    class="form-input"
                    value={p().description}
                    onInput={(e) => patch('description', e.currentTarget.value)}
                  />
                </label>
                <div class="admin-content-upload-row">
                  <label class="form-field">
                    <span class="form-label">preview image url</span>
                    <input
                      class="form-input"
                      value={p().image}
                      onInput={(e) => patch('image', e.currentTarget.value)}
                    />
                  </label>
                  <label class="shop-btn shop-btn-secondary admin-upload-btn">
                    {uploading() ? 'uploading…' : 'upload image'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
                      hidden
                      onChange={async (e) => {
                        const file = e.currentTarget.files?.[0]
                        e.currentTarget.value = ''
                        if (file) await uploadImage(file)
                      }}
                    />
                  </label>
                </div>
                <Show when={p().image}>
                  <img class="admin-content-preview" src={p().image} alt="" />
                </Show>
                <label class="form-field">
                  <span class="form-label">kind</span>
                  <select
                    class="form-input"
                    value={p().kind}
                    onChange={(e) => patch('kind', e.currentTarget.value as ProjectKind)}
                  >
                    <For each={PROJECT_KINDS}>{(kind) => <option value={kind}>{kind}</option>}</For>
                  </select>
                </label>
                <label class="form-field">
                  <span class="form-label">color</span>
                  <input
                    class="form-input"
                    value={p().color}
                    onInput={(e) => patch('color', e.currentTarget.value)}
                  />
                </label>
                <label class="form-field">
                  <span class="form-label">host / ip</span>
                  <input
                    class="form-input"
                    value={p().host}
                    onInput={(e) => patch('host', e.currentTarget.value)}
                  />
                </label>
                <label class="form-field">
                  <span class="form-label">port</span>
                  <input
                    class="form-input"
                    type="number"
                    min="1"
                    max="65535"
                    value={p().port}
                    onInput={(e) => patch('port', Math.max(1, Math.min(65535, Number(e.currentTarget.value) || 1)))}
                  />
                </label>
                <label class="form-field">
                  <span class="form-label">order</span>
                  <input
                    class="form-input"
                    type="number"
                    value={p().order}
                    onInput={(e) => patch('order', Number(e.currentTarget.value) || 0)}
                  />
                </label>
                <label class="form-field form-field-full">
                  <span class="form-label">markdown body</span>
                  <textarea
                    class="form-textarea"
                    rows="8"
                    value={p().body}
                    onInput={(e) => patch('body', e.currentTarget.value)}
                  />
                </label>
              </div>
            </Show>
          </>
        )}
      </Show>
    </section>
  )
}
