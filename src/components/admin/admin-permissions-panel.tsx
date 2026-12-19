import { For, Show, createSignal, onMount } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  createManagedUser,
  getSectionPermissions,
  grantSectionAccess,
  revokeSectionAccess,
  type SectionPermissionsUser,
} from '@/lib/api/admin'
import { localized } from '@/lib/localize'
import { EmptyState } from '@/components/ui'
import { toErrorMessage } from '@/lib/async-state'

export function AdminPermissionsPanel(props: { lang: Lang }) {
  const [sections, setSections] = createSignal<string[]>([])
  const [users, setUsers] = createSignal<SectionPermissionsUser[]>([])
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal<string | null>(null)
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null)
  const [notice, setNotice] = createSignal<string | null>(null)
  const [newEmail, setNewEmail] = createSignal('')
  const [newPassword, setNewPassword] = createSignal('')
  const [newGrants, setNewGrants] = createSignal<string[]>([])

  async function load() {
    setLoading(true)
    try {
      const payload = await getSectionPermissions()
      setSections(payload.sections ?? [])
      setUsers(payload.users ?? [])
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'Failed to load permissions'))
    } finally {
      setLoading(false)
    }
  }

  onMount(() => {
    void load()
  })

  async function toggleGrant(user: SectionPermissionsUser, section: string) {
    const key = `${user.id}:${section}`
    setBusy(key)
    setErrorMsg(null)
    setNotice(null)
    try {
      if (user.grants.includes(section)) {
        await revokeSectionAccess(user.id, section)
      } else {
        await grantSectionAccess(user.id, section)
      }
      await load()
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'Failed to update access'))
    } finally {
      setBusy(null)
    }
  }

  function toggleNewGrant(section: string) {
    setNewGrants((prev) =>
      prev.includes(section) ? prev.filter((item) => item !== section) : [...prev, section],
    )
  }

  async function createUser() {
    setBusy('create')
    setErrorMsg(null)
    setNotice(null)
    try {
      const user = await createManagedUser({
        email: newEmail().trim(),
        password: newPassword(),
        grants: newGrants(),
      })
      setNewEmail('')
      setNewPassword('')
      setNewGrants([])
      setNotice(localized(props.lang, `created ${user.user.email}`, `создан ${user.user.email}`))
      await load()
    } catch (err) {
      setErrorMsg(toErrorMessage(err, 'Failed to create user'))
    } finally {
      setBusy(null)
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
      <Show when={notice()}>
        <p class="checkout-hint">{notice()}</p>
      </Show>

      <div class="admin-order-card">
        <div class="order-card-top">
          <h2>{localized(props.lang, 'new user', 'новый пользователь')}</h2>
        </div>
        <div class="auth-form">
          <label class="form-field">
            <span class="form-label">Email</span>
            <input
              class="form-input"
              type="email"
              autocomplete="off"
              value={newEmail()}
              onInput={(e) => setNewEmail(e.currentTarget.value)}
            />
          </label>
          <label class="form-field">
            <span class="form-label">{localized(props.lang, 'password', 'пароль')}</span>
            <input
              class="form-input"
              type="password"
              autocomplete="new-password"
              value={newPassword()}
              onInput={(e) => setNewPassword(e.currentTarget.value)}
            />
          </label>
          <div class="form-field">
            <span class="form-label">{localized(props.lang, 'sections', 'разделы')}</span>
            <div class="auth-actions">
              <For each={sections()}>
                {(section) => (
                  <button
                    type="button"
                    class={`shop-btn ${newGrants().includes(section) ? '' : 'shop-btn-secondary'}`}
                    onClick={() => toggleNewGrant(section)}
                  >
                    {section}
                  </button>
                )}
              </For>
            </div>
          </div>
        </div>
        <div class="auth-actions">
          <button
            type="button"
            class="shop-btn"
            disabled={busy() !== null || !newEmail().trim() || newPassword().length < 8}
            onClick={() => void createUser()}
          >
            {localized(props.lang, 'create user', 'создать пользователя')}
          </button>
        </div>
      </div>

      <Show when={!loading()} fallback={<p class="checkout-hint">{localized(props.lang, 'loading...', 'загрузка...')}</p>}>
        <Show
          when={users().length > 0}
          fallback={<EmptyState message={localized(props.lang, 'no users', 'нет пользователей')} />}
        >
          <For each={users()}>
            {(user) => (
              <div class="admin-order-card">
                <div class="order-card-top">
                  <h2>{user.email}</h2>
                  <span class="order-status">{user.role}</span>
                </div>
                <div class="order-card-meta">
                  <span>
                    {user.emailVerified
                      ? localized(props.lang, 'email verified', 'email подтверждён')
                      : localized(props.lang, 'email not verified', 'email не подтверждён')}
                  </span>
                  <span>{new Date(user.createdAt).toLocaleDateString()}</span>
                </div>
                <div class="auth-actions">
                  <For each={sections()}>
                    {(section) => {
                      const granted = () => user.grants.includes(section)
                      return (
                        <button
                          type="button"
                          class={`shop-btn ${granted() ? '' : 'shop-btn-secondary'}`}
                          disabled={busy() === `${user.id}:${section}`}
                          onClick={() => void toggleGrant(user, section)}
                        >
                          {granted() ? '✓ ' : '+ '}
                          {section}
                        </button>
                      )
                    }}
                  </For>
                </div>
              </div>
            )}
          </For>
        </Show>
      </Show>
    </section>
  )
}
