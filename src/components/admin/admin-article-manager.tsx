import { For, Show, createEffect, createSignal } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  getAdminContentList,
  getAdminContentArticle,
  createAdminContentArticle,
  updateAdminContentArticle,
  deleteAdminContentArticle,
  type AdminContentArticle,
} from '@/lib/api/admin-content'
import { localized } from '@/lib/localize'
import { EmptyState } from '@/components/ui'
import { toErrorMessage } from '@/lib/async-state'

export function AdminArticleManager(props: { lang: Lang; type: 'news' | 'blog' }) {
  const [articles, setArticles] = createSignal<AdminContentArticle[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | null>(null)
  const [editSlug, setEditSlug] = createSignal<string | null>(null)
  const [newOpen, setNewOpen] = createSignal(false)

  const [newSlug, setNewSlug] = createSignal('')
  const [newTitle, setNewTitle] = createSignal('')
  const [newExcerpt, setNewExcerpt] = createSignal('')
  const [newPublishedAt, setNewPublishedAt] = createSignal('')
  const [newContent, setNewContent] = createSignal('')

  const [editTitle, setEditTitle] = createSignal('')
  const [editExcerpt, setEditExcerpt] = createSignal('')
  const [editPublishedAt, setEditPublishedAt] = createSignal('')
  const [editContent, setEditContent] = createSignal('')

  const [creating, setCreating] = createSignal(false)
  const [confirmDelete, setConfirmDelete] = createSignal<string | null>(null)

  const loadArticles = async () => {
    setLoading(true)
    try {
      const data = await getAdminContentList(props.type)
      setArticles(data.en)
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load'))
    }
    setLoading(false)
  }

  createEffect(() => {
    void loadArticles()
  })

  const handleCreate = async () => {
    const slug = newSlug().trim()
    if (!slug) return
    setCreating(true)
    try {
      await createAdminContentArticle(props.type, {
        en: {
          slug,
          title: newTitle().trim() || slug,
          excerpt: newExcerpt().trim() || undefined,
          publishedAt: newPublishedAt().trim() || undefined,
          content: newContent(),
        },
      })
      setNewOpen(false)
      setNewSlug('')
      setNewTitle('')
      setNewExcerpt('')
      setNewPublishedAt('')
      setNewContent('')
      await loadArticles()
    } catch (err) {
      setError(toErrorMessage(err, 'Create failed'))
    }
    setCreating(false)
  }

  const openEditor = async (slug: string) => {
    try {
      const data = await getAdminContentArticle(props.type, slug)
      setEditSlug(slug)
      setEditTitle(data.en?.title || slug)
      setEditExcerpt(data.en?.excerpt || '')
      setEditPublishedAt(data.en?.publishedAt || '')
      setEditContent(data.en?.content || '')
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load article'))
    }
  }

  const handleSave = async (slug: string) => {
    try {
      await updateAdminContentArticle(props.type, slug, {
        en: {
          title: editTitle(),
          excerpt: editExcerpt(),
          publishedAt: editPublishedAt(),
          content: editContent(),
        },
      })
      setEditSlug(null)
      await loadArticles()
    } catch (err) {
      setError(toErrorMessage(err, 'Save failed'))
    }
  }

  const handleDelete = async (slug: string) => {
    try {
      await deleteAdminContentArticle(props.type, slug)
      setConfirmDelete(null)
      setEditSlug(null)
      await loadArticles()
    } catch (err) {
      setError(toErrorMessage(err, 'Delete failed'))
    }
  }

  return (
    <section class="admin-orders">
      <Show when={error()}>
        <div class="confirm-overlay" onClick={() => setError(null)}>
          <div class="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <p class="confirm-text">{error()}</p>
            <div class="confirm-actions">
              <button class="shop-btn" onClick={() => setError(null)}>
                {localized(props.lang, 'ok', 'ok')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <Show when={confirmDelete()}>
        <div class="confirm-overlay" onClick={() => setConfirmDelete(null)}>
          <div class="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <p class="confirm-text">{localized(props.lang, 'Delete', 'Delete')} "{confirmDelete()}"?</p>
            <div class="confirm-actions">
              <button class="shop-btn shop-btn-danger" onClick={() => handleDelete(confirmDelete()!)}>
                {localized(props.lang, 'delete', 'delete')}
              </button>
              <button class="shop-btn shop-btn-secondary" onClick={() => setConfirmDelete(null)}>
                {localized(props.lang, 'cancel', 'cancel')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <div class="auth-actions">
        <button class="shop-btn" onClick={() => setNewOpen((v) => !v)}>
          {newOpen() ? localized(props.lang, 'cancel', 'cancel') : localized(props.lang, 'new article', 'new article')}
        </button>
      </div>

      <Show when={newOpen()}>
        <div class="auth-form">
          <h3>{localized(props.lang, 'new article', 'new article')}</h3>
          <label class="form-field">
            <span class="form-label">slug</span>
            <input
              class="form-input"
              value={newSlug()}
              onInput={(e) => setNewSlug(e.currentTarget.value)}
              placeholder="my-article-slug"
            />
          </label>
          <label class="form-field">
            <span class="form-label">date</span>
            <input
              class="form-input"
              value={newPublishedAt()}
              onInput={(e) => setNewPublishedAt(e.currentTarget.value)}
              placeholder="2026-01-01"
            />
          </label>
          <label class="form-field">
            <span class="form-label">{localized(props.lang, 'title', 'title')}</span>
            <input class="form-input" value={newTitle()} onInput={(e) => setNewTitle(e.currentTarget.value)} />
          </label>
          <label class="form-field">
            <span class="form-label">excerpt</span>
            <input class="form-input" value={newExcerpt()} onInput={(e) => setNewExcerpt(e.currentTarget.value)} />
          </label>
          <label class="form-field form-field-full">
            <span class="form-label">{localized(props.lang, 'content', 'content')}</span>
            <textarea
              class="form-textarea"
              rows="6"
              value={newContent()}
              onInput={(e) => setNewContent(e.currentTarget.value)}
            />
          </label>
          <div class="auth-actions">
            <button class="shop-btn" onClick={handleCreate} disabled={!newSlug().trim() || creating()}>
              {creating() ? '...' : localized(props.lang, 'create', 'create')}
            </button>
          </div>
        </div>
      </Show>

      <Show when={loading()}>
        <div class="release-download-spinner admin-spinner-md" />
      </Show>

      <Show when={!loading() && articles().length === 0}>
        <EmptyState message={localized(props.lang, 'no articles', 'no articles')} />
      </Show>

      <For each={articles()}>
        {(article) => (
          <div class="admin-order-card">
            <div class="order-card-top">
              <h2>{article.title || article.slug}</h2>
              <span class="order-status">{article.publishedAt}</span>
            </div>
            <Show when={article.excerpt}>
              <p class="admin-excerpt">{article.excerpt}</p>
            </Show>
            <Show
              when={editSlug() === article.slug}
              fallback={
                <div class="auth-actions">
                  <button class="shop-btn" onClick={() => openEditor(article.slug)}>
                    {localized(props.lang, 'edit', 'edit')}
                  </button>
                  <button class="shop-btn shop-btn-secondary" onClick={() => setConfirmDelete(article.slug)}>
                    {localized(props.lang, 'delete', 'delete')}
                  </button>
                </div>
              }
            >
              <div class="auth-form">
                <label class="form-field">
                  <span class="form-label">{localized(props.lang, 'title', 'title')}</span>
                  <input class="form-input" value={editTitle()} onInput={(e) => setEditTitle(e.currentTarget.value)} />
                </label>
                <label class="form-field">
                  <span class="form-label">excerpt</span>
                  <input
                    class="form-input"
                    value={editExcerpt()}
                    onInput={(e) => setEditExcerpt(e.currentTarget.value)}
                  />
                </label>
                <label class="form-field">
                  <span class="form-label">date</span>
                  <input
                    class="form-input"
                    value={editPublishedAt()}
                    onInput={(e) => setEditPublishedAt(e.currentTarget.value)}
                    placeholder="2026-01-01"
                  />
                </label>
                <label class="form-field form-field-full">
                  <span class="form-label">{localized(props.lang, 'content', 'content')}</span>
                  <textarea
                    class="form-textarea"
                    rows="8"
                    value={editContent()}
                    onInput={(e) => setEditContent(e.currentTarget.value)}
                  />
                </label>
                <div class="auth-actions">
                  <button class="shop-btn" onClick={() => handleSave(article.slug)}>
                    {localized(props.lang, 'save', 'save')}
                  </button>
                  <button class="shop-btn shop-btn-secondary" onClick={() => setEditSlug(null)}>
                    {localized(props.lang, 'cancel', 'cancel')}
                  </button>
                </div>
              </div>
            </Show>
          </div>
        )}
      </For>
    </section>
  )
}
