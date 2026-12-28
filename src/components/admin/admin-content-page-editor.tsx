import { For, Show, createEffect, createSignal } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  getAdminContentPage,
  saveAdminContentPage,
  saveAdminContentPageRaw,
  uploadAdminContentMedia,
} from '@/lib/api/admin-content'
import { refreshPageContent } from '@/lib/content-pages'
import { localized } from '@/lib/localize'
import { toErrorMessage } from '@/lib/async-state'
import {
  CONTENT_BLOCK_TYPES,
  CONTENT_MODULE_TYPES,
  parseContentMdx,
  sanitizeContentPage,
  serializeContentPage,
} from '../../../shared/content-model'
import type { ContentBlock, ContentChapter, ContentModule, ContentPage } from '../../../shared/content-model'

type DragState =
  | { kind: 'chapter'; ci: number }
  | { kind: 'module'; ci: number; mi: number }
  | { kind: 'block'; ci: number; mi: number; bi: number }

function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`
}

function moveEntry<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list
  const next = [...list]
  const [item] = next.splice(from, 1)
  const clamped = Math.max(0, Math.min(next.length, to))
  next.splice(clamped, 0, item)
  return next
}

function JsonField(props: { label: string; value: unknown; onChange: (value: unknown) => void }) {
  const [text, setText] = createSignal('')
  const [invalid, setInvalid] = createSignal(false)
  let editing = false
  createEffect(() => {
    const formatted = JSON.stringify(props.value ?? {}, null, 2)
    if (!editing) setText(formatted)
  })
  return (
    <label class="form-field form-field-full">
      <span class="form-label">{props.label}</span>
      <textarea
        class="form-textarea admin-json-area"
        rows="3"
        value={text()}
        onFocus={() => {
          editing = true
        }}
        onBlur={() => {
          editing = false
        }}
        onInput={(e) => {
          const raw = e.currentTarget.value
          setText(raw)
          try {
            props.onChange(raw.trim() ? JSON.parse(raw) : {})
            setInvalid(false)
          } catch {
            setInvalid(true)
          }
        }}
      />
      <Show when={invalid()}>
        <span class="checkout-hint">invalid JSON — keep editing</span>
      </Show>
    </label>
  )
}

function UploadButton(props: { label?: string; onUploaded: (url: string) => void }) {
  const [busy, setBusy] = createSignal(false)
  const [err, setErr] = createSignal('')
  return (
    <>
      <label class="shop-btn shop-btn-secondary admin-upload-btn">
        {busy() ? 'uploading…' : (props.label ?? 'upload image')}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
          hidden
          onChange={async (e) => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (!file) return
            setBusy(true)
            setErr('')
            try {
              const result = await uploadAdminContentMedia(file)
              props.onUploaded(result.url)
            } catch (error) {
              setErr(toErrorMessage(error, 'upload failed'))
            }
            setBusy(false)
          }}
        />
      </label>
      <Show when={err()}>
        <span class="checkout-hint">{err()}</span>
      </Show>
    </>
  )
}

function ModuleConfigFields(props: {
  module: ContentModule
  onChange: (config: Record<string, unknown>) => void
}) {
  const cfg = () => props.module.config ?? {}
  const text = (key: string) => (typeof cfg()[key] === 'string' ? (cfg()[key] as string) : '')
  const setText = (key: string, value: string) => {
    const next = { ...cfg() }
    if (value) next[key] = value
    else delete next[key]
    props.onChange(next)
  }
  const setValue = (key: string, value: unknown) => {
    const next = { ...cfg() }
    if (value === undefined || value === null || value === '') delete next[key]
    else next[key] = value
    props.onChange(next)
  }
  const tags = () => (Array.isArray(cfg().tags) ? (cfg().tags as unknown[]).map(String) : [])
  return (
    <>
      <Show when={props.module.type === 'prose'}>
        <div class="admin-content-fields">
          <label class="form-field">
            <span class="form-label">section css class (optional)</span>
            <input
              class="form-input"
              value={text('sectionClass')}
              placeholder="bio-actual"
              onInput={(e) => setText('sectionClass', e.currentTarget.value)}
            />
          </label>
          <label class="form-field">
            <span class="form-label">list css class (optional)</span>
            <input
              class="form-input"
              value={text('listClass')}
              placeholder="bio-facts"
              onInput={(e) => setText('listClass', e.currentTarget.value)}
            />
          </label>
          <label class="form-field">
            <span class="form-label">group consecutive images</span>
            <input
              type="checkbox"
              checked={Boolean(cfg().groupImages)}
              onChange={(e) => setValue('groupImages', e.currentTarget.checked ? true : undefined)}
            />
          </label>
        </div>
      </Show>
      <Show when={props.module.type === 'link-tree'}>
        <div class="admin-content-fields">
          <label class="form-field">
            <span class="form-label">link tree layout</span>
            <select
              class="form-input"
              value={text('variant') || 'default'}
              onChange={(e) => setValue('variant', e.currentTarget.value === 'default' ? undefined : e.currentTarget.value)}
            >
              <option value="default">default</option>
              <option value="logo-tree">logo tree</option>
              <option value="projects">projects list</option>
            </select>
          </label>
        </div>
      </Show>
      <Show when={props.module.type === 'genre-map'}>
        <div class="admin-content-fields">
          <label class="form-field">
            <span class="form-label">genres heading</span>
            <input
              class="form-input"
              value={text('genresTitle')}
              onInput={(e) => setText('genresTitle', e.currentTarget.value)}
            />
          </label>
          <label class="form-field form-field-full">
            <span class="form-label">genre note</span>
            <textarea
              class="form-textarea"
              rows="3"
              value={text('note')}
              onInput={(e) => setText('note', e.currentTarget.value)}
            />
          </label>
          <label class="form-field form-field-full">
            <span class="form-label">genre map legend</span>
            <input
              class="form-input"
              value={text('legend')}
              onInput={(e) => setText('legend', e.currentTarget.value)}
            />
          </label>
          <label class="form-field">
            <span class="form-label">tags label</span>
            <input
              class="form-input"
              value={text('tagsLabel')}
              onInput={(e) => setText('tagsLabel', e.currentTarget.value)}
            />
          </label>
          <label class="form-field form-field-full">
            <span class="form-label">tags (comma separated)</span>
            <input
              class="form-input"
              value={tags().join(', ')}
              onInput={(e) =>
                setValue(
                  'tags',
                  e.currentTarget.value
                    .split(',')
                    .map((tag) => tag.trim())
                    .filter(Boolean),
                )
              }
            />
          </label>
          <p class="admin-content-hint">
            genre tree nodes and decaying genres are edited in the module config JSON below.
          </p>
        </div>
      </Show>
      <Show when={props.module.type === 'dep-graph'}>
        <p class="admin-content-hint">dependency graph groups are edited in the module config JSON below.</p>
      </Show>
    </>
  )
}

function BlockFields(props: {
  block: ContentBlock
  setField: (key: string, value: unknown) => void
}) {
  const b = () => props.block
  const textValue = (key: string) => (typeof b()[key] === 'string' ? (b()[key] as string) : '')
  const input = (key: string, label: string, placeholder = '') => (
    <label class="form-field">
      <span class="form-label">{label}</span>
      <input
        class="form-input"
        value={textValue(key)}
        placeholder={placeholder}
        onInput={(e) => props.setField(key, e.currentTarget.value)}
      />
    </label>
  )
  return (
    <div class="admin-content-fields">
      <Show when={!['image', 'card', 'site', 'link', 'link-button', 'list'].includes(b().type)}>
        <label class="form-field form-field-full">
          <span class="form-label">text</span>
          <textarea
            class="form-textarea"
            rows="3"
            value={textValue('text')}
            onInput={(e) => props.setField('text', e.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={b().type === 'heading'}>
        <label class="form-field">
          <span class="form-label">heading level (2-4)</span>
          <input
            class="form-input"
            type="number"
            min="2"
            max="4"
            value={Number(typeof b().level === 'number' ? b().level : 2)}
            onInput={(e) => props.setField('level', Number(e.currentTarget.value) || 2)}
          />
        </label>
        <label class="form-field form-field-full">
          <span class="form-label">heading text</span>
          <input
            class="form-input"
            value={textValue('text')}
            onInput={(e) => props.setField('text', e.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={b().type === 'image'}>
        <div class="admin-content-upload-row">
          {input('src', 'image url / uploaded path', '/api/content/media/...')}
          <UploadButton onUploaded={(url) => props.setField('src', url)} />
        </div>
        {input('alt', 'alt text')}
        {input('caption', 'caption')}
        {input('href', 'link url (optional)')}
        <Show when={b().src}>
          <img class="admin-content-preview" src={String(b().src)} alt="" />
        </Show>
      </Show>
      <Show when={b().type === 'list'}>
        <label class="form-field form-field-full">
          <span class="form-label">list items (one per line)</span>
          <textarea
            class="form-textarea"
            rows="5"
            value={(Array.isArray(b().items) ? (b().items as unknown[]) : []).map(String).join('\n')}
            onInput={(e) =>
              props.setField(
                'items',
                e.currentTarget.value
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean),
              )
            }
          />
        </label>
      </Show>
      <Show when={b().type === 'link'}>
        <div class="admin-content-upload-row">
          {input('img', 'preview image url', '/media/... or uploaded')}
          <UploadButton onUploaded={(url) => props.setField('img', url)} />
        </div>
        {input('label', 'label')}
        {input('href', 'href', 'https://... or /route')}
        {input('desc', 'description')}
        <div class="admin-content-upload-row">
          {input('logo', 'logo slug/filename', 'bandcamp')}
        </div>
        {input('warn', 'warning note')}
      </Show>
      <Show when={b().type === 'link-button'}>
        {input('label', 'button label')}
        {input('href', 'href', 'https://... or /route')}
        {input('className', 'optional css class', 'bio-chat-story')}
      </Show>
      <Show when={b().type === 'card'}>
        <div class="admin-content-upload-row">
          {input('avatar', 'avatar image url')}
          <UploadButton onUploaded={(url) => props.setField('avatar', url)} />
        </div>
        {input('name', 'name')}
        {input('role', 'role')}
        {input('url', 'url', 'https://...')}
        <label class="form-field form-field-full">
          <span class="form-label">text</span>
          <textarea
            class="form-textarea"
            rows="2"
            value={textValue('text')}
            onInput={(e) => props.setField('text', e.currentTarget.value)}
          />
        </label>
      </Show>
      <Show when={b().type === 'site'}>
        <div class="admin-content-upload-row">
          {input('badge', 'badge image url')}
          <UploadButton onUploaded={(url) => props.setField('badge', url)} />
        </div>
        {input('name', 'site name')}
        {input('url', 'site url')}
        {input('owner', 'owner')}
      </Show>
      <Show when={b().type === 'graph-item'}>
        {input('group', 'group')}
        {input('label', 'label')}
        {input('href', 'href')}
        {input('logo', 'logo filename', 'nixos')}
        {input('warn', 'warning note')}
      </Show>
      <details class="admin-content-advanced">
        <summary>advanced block data (JSON)</summary>
        <JsonField
          label="block data"
          value={Object.fromEntries(Object.entries(b()).filter(([key]) => !['id', 'type', 'text'].includes(key)))}
          onChange={(data) => {
            const record = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {}
            for (const key of Object.keys(b())) {
              if (!['id', 'type', 'text'].includes(key) && !(key in record)) props.setField(key, undefined)
            }
            for (const [key, value] of Object.entries(record)) {
              if (!['id', 'type', 'text'].includes(key)) props.setField(key, value)
            }
          }}
        />
      </details>
    </div>
  )
}

export function AdminContentPageEditor(props: { lang: Lang; pageKey: string; pageLabel: string }) {
  const [page, setPage] = createSignal<ContentPage | null>(null)
  const [raw, setRaw] = createSignal('')
  const [mode, setMode] = createSignal<'structured' | 'raw'>('structured')
  const [loading, setLoading] = createSignal(true)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)
  const [status, setStatus] = createSignal('')
  const [drag, setDrag] = createSignal<DragState | null>(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getAdminContentPage(props.pageKey)
      if (data.en) {
        setPage(data.en.page)
        setRaw(data.en.content)
      }
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load page'))
    }
    setLoading(false)
  }

  createEffect(() => {
    void props.pageKey
    void load()
  })

  const mutate = (fn: (draft: ContentPage) => void) => {
    setPage((cur) => {
      if (!cur) return cur
      const next = structuredClone(cur)
      fn(next)
      return next
    })
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const result =
        mode() === 'raw'
          ? await saveAdminContentPageRaw(props.pageKey, raw())
          : await saveAdminContentPage(props.pageKey, page()!)
      setPage(result.page)
      setRaw(result.content)
      await refreshPageContent(props.pageKey)
      setStatus('saved // live on the site')
      window.setTimeout(() => setStatus((s) => (s.startsWith('saved') ? '' : s)), 2500)
    } catch (err) {
      setError(toErrorMessage(err, 'Save failed'))
    }
    setSaving(false)
  }

  const updateChapter = (ci: number, patch: Partial<ContentChapter>) => {
    mutate((p) => {
      p.chapters[ci] = { ...p.chapters[ci], ...patch }
    })
  }
  const updateModule = (ci: number, mi: number, patch: Partial<ContentModule>) => {
    mutate((p) => {
      p.chapters[ci].modules[mi] = { ...p.chapters[ci].modules[mi], ...patch }
    })
  }
  const setBlockField = (ci: number, mi: number, bi: number, key: string, value: unknown) => {
    mutate((p) => {
      const block = p.chapters[ci].modules[mi].blocks[bi]
      if (value === undefined) delete block[key]
      else block[key] = value
    })
  }

  const handleDropOnChapter = (targetCi: number) => {
    const d = drag()
    setDrag(null)
    if (!d || d.kind !== 'chapter' || d.ci === targetCi) return
    mutate((p) => {
      p.chapters = moveEntry(p.chapters, d.ci, targetCi)
    })
  }
  const handleDropOnModule = (targetCi: number, targetMi: number) => {
    const d = drag()
    setDrag(null)
    if (!d || d.kind !== 'module') return
    if (d.ci === targetCi && d.mi === targetMi) return
    mutate((p) => {
      const source = p.chapters[d.ci].modules
      const [mod] = source.splice(d.mi, 1)
      const dest = p.chapters[targetCi].modules
      const adjusted = d.ci === targetCi && d.mi < targetMi ? targetMi - 1 : targetMi
      dest.splice(adjusted, 0, mod)
    })
  }
  const handleDropOnBlock = (targetCi: number, targetMi: number, targetBi: number) => {
    const d = drag()
    setDrag(null)
    if (!d || d.kind !== 'block') return
    if (d.ci === targetCi && d.mi === targetMi && d.bi === targetBi) return
    mutate((p) => {
      const source = p.chapters[d.ci].modules[d.mi].blocks
      const [blk] = source.splice(d.bi, 1)
      const dest = p.chapters[targetCi].modules[targetMi].blocks
      const adjusted = d.ci === targetCi && d.mi === targetMi && d.bi < targetBi ? targetBi - 1 : targetBi
      dest.splice(adjusted, 0, blk)
    })
  }

  return (
    <section class="admin-content-editor">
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

      <div class="admin-content-head">
        <h3>{props.pageLabel}</h3>
        <div class="admin-content-actions">
          <button
            type="button"
            class={`shop-btn ${mode() === 'structured' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              if (mode() === 'raw') {
                const parsed = sanitizeContentPage(parseContentMdx(raw(), props.pageKey), props.pageKey)
                setPage(parsed)
                setRaw(serializeContentPage(parsed))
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
              if (mode() === 'structured' && page()) setRaw(serializeContentPage(page()!))
              setMode('raw')
            }}
          >
            raw MDX
          </button>
          <button type="button" class="shop-btn" disabled={saving() || loading()} onClick={save}>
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
          <span class="form-label">MDX source (chapters, modules, blocks)</span>
          <textarea
            class="form-textarea admin-mdx-area"
            rows="24"
            spellcheck={false}
            value={raw()}
            onInput={(e) => setRaw(e.currentTarget.value)}
          />
        </label>
      </Show>

      <Show when={!loading() && mode() === 'structured' && page()}>
        {(p) => (
          <div class="admin-content-body">
            <label class="form-field">
              <span class="form-label">page title</span>
              <input
                class="form-input"
                value={p().title}
                onInput={(e) => mutate((draft) => { draft.title = e.currentTarget.value })}
              />
            </label>
            <div class="admin-content-toolbar">
              <button
                type="button"
                class="shop-btn shop-btn-secondary"
                onClick={() =>
                  mutate((draft) => {
                    draft.chapters.push({
                      id: newId('chapter'),
                      title: 'new chapter',
                      config: {},
                      modules: [],
                    })
                  })
                }
              >
                + chapter
              </button>
              <span class="admin-content-hint">drag the handle to reorder chapters, modules and blocks</span>
            </div>

            <For each={p().chapters}>
              {(chapter, ci) => (
                <div
                  class="admin-content-chapter"
                  onDragOver={(e) => {
                    if (drag()?.kind === 'chapter') e.preventDefault()
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    handleDropOnChapter(ci())
                  }}
                >
                  <div class="admin-content-chapter-head">
                    <span
                      class="admin-drag-handle"
                      draggable={true}
                      title="drag to reorder chapter"
                      onDragStart={(e) => {
                        e.stopPropagation()
                        e.dataTransfer?.setData('text/plain', `chapter:${ci()}`)
                        setDrag({ kind: 'chapter', ci: ci() })
                      }}
                      onDragEnd={() => setDrag(null)}
                    >
                      ⋮⋮
                    </span>
                    <input
                      class="form-input admin-content-title-input"
                      value={chapter.title}
                      placeholder="chapter title"
                      onInput={(e) => updateChapter(ci(), { title: e.currentTarget.value })}
                    />
                    <button
                      type="button"
                      class="shop-btn shop-btn-secondary"
                      disabled={ci() === 0}
                      onClick={() => mutate((draft) => { draft.chapters = moveEntry(draft.chapters, ci(), ci() - 1) })}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      class="shop-btn shop-btn-secondary"
                      disabled={ci() === p().chapters.length - 1}
                      onClick={() => mutate((draft) => { draft.chapters = moveEntry(draft.chapters, ci(), ci() + 1) })}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      class="shop-btn shop-btn-danger"
                      onClick={() => mutate((draft) => { draft.chapters.splice(ci(), 1) })}
                    >
                      delete
                    </button>
                  </div>
                  <div class="admin-content-fields">
                    <label class="form-field">
                      <span class="form-label">chapter layout</span>
                      <select
                        class="form-input"
                        value={typeof chapter.config.layout === 'string' ? chapter.config.layout : 'default'}
                        onChange={(e) => {
                          const config = { ...chapter.config }
                          if (e.currentTarget.value === 'default') delete config.layout
                          else config.layout = e.currentTarget.value
                          updateChapter(ci(), { config })
                        }}
                      >
                        <option value="default">default flow</option>
                        <option value="hero">hero (intro left, modules right)</option>
                        <option value="bottom-row">bottom row (two columns)</option>
                        <option value="special">special sections</option>
                      </select>
                    </label>
                  </div>
                  <details class="admin-content-advanced">
                    <summary>chapter config (JSON)</summary>
                    <JsonField
                      label="config"
                      value={chapter.config}
                      onChange={(value) => updateChapter(ci(), { config: value as Record<string, unknown> })}
                    />
                  </details>

                  <For each={chapter.modules}>
                    {(module, mi) => (
                      <div
                        class="admin-content-module"
                        onDragOver={(e) => {
                          if (drag()?.kind === 'module') e.preventDefault()
                        }}
                        onDrop={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                          handleDropOnModule(ci(), mi())
                        }}
                      >
                        <div class="admin-content-module-head">
                          <span
                            class="admin-drag-handle"
                            draggable={true}
                            title="drag to reorder module"
                            onDragStart={(e) => {
                              e.stopPropagation()
                              e.dataTransfer?.setData('text/plain', `module:${ci()}:${mi()}`)
                              setDrag({ kind: 'module', ci: ci(), mi: mi() })
                            }}
                            onDragEnd={() => setDrag(null)}
                          >
                            ⋮⋮
                          </span>
                          <select
                            class="form-input admin-content-type-select"
                            value={module.type}
                            onChange={(e) => updateModule(ci(), mi(), { type: e.currentTarget.value })}
                          >
                            <For each={CONTENT_MODULE_TYPES}>
                              {(type) => <option value={type}>{type}</option>}
                            </For>
                            <Show when={!(CONTENT_MODULE_TYPES as readonly string[]).includes(module.type)}>
                              <option value={module.type}>{module.type}</option>
                            </Show>
                          </select>
                          <input
                            class="form-input admin-content-title-input"
                            value={module.title}
                            placeholder="module title"
                            onInput={(e) => updateModule(ci(), mi(), { title: e.currentTarget.value })}
                          />
                          <button
                            type="button"
                            class="shop-btn shop-btn-secondary"
                            disabled={mi() === 0}
                            onClick={() =>
                              mutate((draft) => {
                                draft.chapters[ci()].modules = moveEntry(draft.chapters[ci()].modules, mi(), mi() - 1)
                              })
                            }
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            class="shop-btn shop-btn-secondary"
                            disabled={mi() === chapter.modules.length - 1}
                            onClick={() =>
                              mutate((draft) => {
                                draft.chapters[ci()].modules = moveEntry(draft.chapters[ci()].modules, mi(), mi() + 1)
                              })
                            }
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            class="shop-btn shop-btn-danger"
                            onClick={() => mutate((draft) => { draft.chapters[ci()].modules.splice(mi(), 1) })}
                          >
                            delete
                          </button>
                        </div>
                        <ModuleConfigFields
                          module={module}
                          onChange={(config) => updateModule(ci(), mi(), { config })}
                        />
                        <details class="admin-content-advanced">
                          <summary>module config (JSON)</summary>
                          <JsonField
                            label="config"
                            value={module.config}
                            onChange={(value) => updateModule(ci(), mi(), { config: value as Record<string, unknown> })}
                          />
                        </details>

                        <For each={module.blocks}>
                          {(block, bi) => (
                            <div
                              class="admin-content-block"
                              onDragOver={(e) => {
                                if (drag()?.kind === 'block') e.preventDefault()
                              }}
                              onDrop={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                handleDropOnBlock(ci(), mi(), bi())
                              }}
                            >
                              <div class="admin-content-block-head">
                                <span
                                  class="admin-drag-handle"
                                  draggable={true}
                                  title="drag to reorder block"
                                  onDragStart={(e) => {
                                    e.stopPropagation()
                                    e.dataTransfer?.setData('text/plain', `block:${ci()}:${mi()}:${bi()}`)
                                    setDrag({ kind: 'block', ci: ci(), mi: mi(), bi: bi() })
                                  }}
                                  onDragEnd={() => setDrag(null)}
                                >
                                  ⋮⋮
                                </span>
                                <select
                                  class="form-input admin-content-type-select"
                                  value={block.type}
                                  onChange={(e) => setBlockField(ci(), mi(), bi(), 'type', e.currentTarget.value)}
                                >
                                  <For each={CONTENT_BLOCK_TYPES}>
                                    {(type) => <option value={type}>{type}</option>}
                                  </For>
                                  <Show when={!(CONTENT_BLOCK_TYPES as readonly string[]).includes(block.type)}>
                                    <option value={block.type}>{block.type}</option>
                                  </Show>
                                </select>
                                <span class="admin-content-block-id">{block.id}</span>
                                <button
                                  type="button"
                                  class="shop-btn shop-btn-secondary"
                                  disabled={bi() === 0}
                                  onClick={() =>
                                    mutate((draft) => {
                                      const blocks = draft.chapters[ci()].modules[mi()].blocks
                                      blocks.splice(0, blocks.length, ...moveEntry(blocks, bi(), bi() - 1))
                                    })
                                  }
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  class="shop-btn shop-btn-secondary"
                                  disabled={bi() === module.blocks.length - 1}
                                  onClick={() =>
                                    mutate((draft) => {
                                      const blocks = draft.chapters[ci()].modules[mi()].blocks
                                      blocks.splice(0, blocks.length, ...moveEntry(blocks, bi(), bi() + 1))
                                    })
                                  }
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  class="shop-btn shop-btn-danger"
                                  onClick={() =>
                                    mutate((draft) => {
                                      draft.chapters[ci()].modules[mi()].blocks.splice(bi(), 1)
                                    })
                                  }
                                >
                                  delete
                                </button>
                              </div>
                              <BlockFields
                                block={block}
                                setField={(key, value) => setBlockField(ci(), mi(), bi(), key, value)}
                              />
                            </div>
                          )}
                        </For>
                        <button
                          type="button"
                          class="shop-btn shop-btn-secondary"
                          onClick={() =>
                            mutate((draft) => {
                              draft.chapters[ci()].modules[mi()].blocks.push({
                                id: newId('block'),
                                type: 'paragraph',
                                text: '',
                              })
                            })
                          }
                        >
                          + block
                        </button>
                      </div>
                    )}
                  </For>
                  <button
                    type="button"
                    class="shop-btn shop-btn-secondary"
                    onClick={() =>
                      mutate((draft) => {
                        draft.chapters[ci()].modules.push({
                          id: newId('module'),
                          type: 'prose',
                          title: 'new module',
                          config: {},
                          blocks: [],
                        })
                      })
                    }
                  >
                    + module
                  </button>
                </div>
              )}
            </For>
          </div>
        )}
      </Show>
    </section>
  )
}
