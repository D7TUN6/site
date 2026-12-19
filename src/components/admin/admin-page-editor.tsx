import { Show, createEffect, createSignal } from 'solid-js'
import type { Lang } from '@/types/content'
import { getAdminContentPage, updateAdminContentPage } from '@/lib/api/admin-content'
import { localized } from '@/lib/localize'
import { toErrorMessage } from '@/lib/async-state'

export function AdminPageEditor(props: { lang: Lang; pageKey: string; pageLabel: string }) {
  const [content, setContent] = createSignal('')
  const [loading, setLoading] = createSignal(true)
  const [saving, setSaving] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const data = await getAdminContentPage(props.pageKey)
      setContent(data.en?.content || '')
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load'))
    }
    setLoading(false)
  }

  createEffect(() => {
    void load()
  })

  const handleSave = async () => {
    setSaving(true)
    try {
      await updateAdminContentPage(props.pageKey, { en: { content: content() } })
      setError(null)
    } catch (err) {
      setError(toErrorMessage(err, 'Save failed'))
    }
    setSaving(false)
  }

  return (
    <section class="admin-orders">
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

      <h3>{props.pageLabel}</h3>

      <Show when={loading()}>
        <div class="release-download-spinner admin-spinner" />
      </Show>

      <Show when={!loading()}>
        <div class="auth-form">
          <label class="form-field form-field-full">
            <span class="form-label">{localized(props.lang, 'content (MDX)', 'content (MDX)')}</span>
            <textarea
              class="form-textarea"
              rows="16"
              value={content()}
              onInput={(e) => setContent(e.currentTarget.value)}
            />
          </label>
          <div class="auth-actions">
            <button class="shop-btn" onClick={handleSave} disabled={saving()}>
              {saving() ? '...' : localized(props.lang, 'save', 'save')}
            </button>
          </div>
        </div>
      </Show>
    </section>
  )
}
