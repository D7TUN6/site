import { For, Show, createEffect, createSignal } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  getAdminArtistApplications,
  getAdminPendingContent,
  reviewAdminArtistApplication,
  reviewAdminContent,
  type AdminArtistApplication,
  type AdminContentItem,
} from '@/lib/api/admin'

import { localized } from '@/lib/localize'
import { EmptyState } from '@/components/ui'
import { toErrorMessage } from '@/lib/async-state'
export function AdminArtistModeration(props: { lang: Lang }) {
  const [applications, setApplications] = createSignal<AdminArtistApplication[]>([])
  const [pendingContent, setPendingContent] = createSignal<AdminContentItem[]>([])
  const [appLoading, setAppLoading] = createSignal(false)
  const [contentLoading, setContentLoading] = createSignal(false)
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null)
  const [appFeedback, setAppFeedback] = createSignal('')
  const [contentFeedback, setContentFeedback] = createSignal('')
  const [reviewAppId, setReviewAppId] = createSignal<number | null>(null)
  const [reviewContentId, setReviewContentId] = createSignal<number | null>(null)

  const load = async () => {
    setAppLoading(true)
    setContentLoading(true)
    try {
      const [m, c] = await Promise.all([getAdminArtistApplications(), getAdminPendingContent()])
      if (m.ok) setApplications(m.applications)
      if (c.ok) setPendingContent(c.items)
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'load failed'))
    }
    setAppLoading(false)
    setContentLoading(false)
  }

  createEffect(() => {
    load()
  })

  const reviewApp = async (id: number, status: 'approved' | 'rejected' | 'sent_back') => {
    try {
      await reviewAdminArtistApplication(id, { status, feedback: appFeedback().trim() || undefined })
      setReviewAppId(null)
      setAppFeedback('')
      await load()
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'review failed'))
    }
  }

  const reviewContent = async (id: number, status: 'approved' | 'rejected') => {
    try {
      await reviewAdminContent(id, { status, feedback: contentFeedback().trim() || undefined })
      setReviewContentId(null)
      setContentFeedback('')
      await load()
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'review failed'))
    }
  }

  return (
    <section class="admin-orders">
      <Show when={errorMsg()}>
        <div
          class="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={localized(props.lang, 'Error', 'Ошибка')}
          onClick={() => setErrorMsg(null)}
        >
          <div class="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <p class="confirm-text" role="alert">
              {errorMsg()}
            </p>
            <div class="confirm-actions">
              <button class="shop-btn" onClick={() => setErrorMsg(null)}>
                {localized(props.lang, 'ok', 'ок')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <h2 class="admin-heading">{localized(props.lang, 'artist applications', 'заявки артистов')}</h2>
      <Show
        when={appLoading() && applications().length === 0}
        fallback={
          <Show when={applications().length === 0}>
            <EmptyState message={localized(props.lang, 'no applications', 'нет заявок')} />
          </Show>
        }
      >
        <div class="release-download-spinner admin-spinner-sm" />
      </Show>
      <For each={applications()}>
        {(app) => (
          <div class="admin-order-card">
            <div class="order-card-top">
              <h2>{app.name}</h2>
              <span
                class={`order-status ${app.status === 'approved' ? 'shop-status-available' : app.status === 'rejected' ? 'shop-status-sold_out' : ''}`}
              >
                {app.status}
              </span>
            </div>
            <div class="order-card-meta">
              <span>{app.userEmail || `user #${app.userId}`}</span>
              <span>{new Date(app.createdAt).toLocaleDateString()}</span>
            </div>
            <Show when={app.bio}>
              <p class="support-ticket-message">{app.bio}</p>
            </Show>
            <Show when={app.links}>
              <div class="order-card-meta">
                {localized(props.lang, 'links:', 'ссылки:')} {app.links}
              </div>
            </Show>
            <Show when={app.feedback}>
              <div class="admin-feedback">
                <strong>{localized(props.lang, 'feedback:', 'отзыв:')}</strong> {app.feedback}
              </div>
            </Show>
            <Show when={reviewAppId() === app.id}>
              <div class="auth-form">
                <label class="form-field form-field-full">
                  <span class="form-label">{localized(props.lang, 'feedback', 'отзыв')}</span>
                  <textarea
                    class="form-textarea"
                    rows="3"
                    value={appFeedback()}
                    onInput={(e) => setAppFeedback(e.currentTarget.value)}
                    placeholder={localized(props.lang, 'reason (optional)', 'причина (опционально)')}
                  />
                </label>
                <div class="auth-actions">
                  <button class="shop-btn" onClick={() => reviewApp(app.id, 'approved')}>
                    {localized(props.lang, 'approve', 'одобрить')}
                  </button>
                  <button class="shop-btn shop-btn-secondary" onClick={() => reviewApp(app.id, 'sent_back')}>
                    {localized(props.lang, 'send back', 'на доработку')}
                  </button>
                  <button
                    class="shop-btn shop-btn-secondary admin-reject-btn"

                    onClick={() => reviewApp(app.id, 'rejected')}
                  >
                    {localized(props.lang, 'reject', 'отклонить')}
                  </button>
                  <button
                    class="shop-btn shop-btn-secondary"
                    onClick={() => {
                      setReviewAppId(null)
                      setAppFeedback('')
                    }}
                  >
                    {localized(props.lang, 'cancel', 'отмена')}
                  </button>
                </div>
              </div>
            </Show>
            <Show when={app.status === 'pending' && reviewAppId() !== app.id}>
              <div class="auth-actions">
                <button class="shop-btn" onClick={() => setReviewAppId(app.id)}>
                  {localized(props.lang, 'review', 'рассмотреть')}
                </button>
              </div>
            </Show>
          </div>
        )}
      </For>

      <h2 class="admin-heading admin-heading--spaced">
        {localized(props.lang, 'pending content', 'контент на модерации')}
      </h2>
      <Show
        when={contentLoading() && pendingContent().length === 0}
        fallback={
          <Show when={pendingContent().length === 0}>
            <EmptyState message={localized(props.lang, 'no content', 'нет контента')} />
          </Show>
        }
      >
        <div class="release-download-spinner admin-spinner-sm" />
      </Show>
      <For each={pendingContent()}>
        {(item) => (
          <div class="admin-order-card">
            <div class="order-card-top">
              <h2>{item.title}</h2>
              <span class="order-status">{item.status}</span>
            </div>
            <div class="order-card-meta">
              <span>{item.artistName}</span>
              <span>{item.type}</span>
              <span>{new Date(item.createdAt).toLocaleDateString()}</span>
            </div>
            <Show when={item.description}>
              <p class="support-ticket-message">{item.description}</p>
            </Show>
            <Show when={item.fileUrl}>
              <div class="order-card-meta">
                <a href={item.fileUrl} target="_blank" rel="noopener noreferrer">
                  {localized(props.lang, 'file', 'файл')}
                </a>
              </div>
            </Show>
            <Show when={item.feedback}>
              <div class="admin-feedback">
                <strong>{localized(props.lang, 'feedback:', 'отзыв:')}</strong> {item.feedback}
              </div>
            </Show>
            <Show when={reviewContentId() === item.id}>
              <div class="auth-form">
                <label class="form-field form-field-full">
                  <span class="form-label">{localized(props.lang, 'feedback', 'отзыв')}</span>
                  <textarea
                    class="form-textarea"
                    rows="3"
                    value={contentFeedback()}
                    onInput={(e) => setContentFeedback(e.currentTarget.value)}
                    placeholder={localized(props.lang, 'reason (optional)', 'причина (опционально)')}
                  />
                </label>
                <div class="auth-actions">
                  <button class="shop-btn" onClick={() => reviewContent(item.id, 'approved')}>
                    {localized(props.lang, 'approve', 'одобрить')}
                  </button>
                  <button
                    class="shop-btn shop-btn-secondary admin-reject-btn"

                    onClick={() => reviewContent(item.id, 'rejected')}
                  >
                    {localized(props.lang, 'reject', 'отклонить')}
                  </button>
                  <button
                    class="shop-btn shop-btn-secondary"
                    onClick={() => {
                      setReviewContentId(null)
                      setContentFeedback('')
                    }}
                  >
                    {localized(props.lang, 'cancel', 'отмена')}
                  </button>
                </div>
              </div>
            </Show>
            <Show when={item.status === 'pending' && reviewContentId() !== item.id}>
              <div class="auth-actions">
                <button class="shop-btn" onClick={() => setReviewContentId(item.id)}>
                  {localized(props.lang, 'review', 'рассмотреть')}
                </button>
              </div>
            </Show>
          </div>
        )}
      </For>
    </section>
  )
}
