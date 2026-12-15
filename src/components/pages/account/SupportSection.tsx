import { For, Show, createSignal, onMount, onCleanup } from 'solid-js'
import { SUPPORT_CATEGORIES } from '@/lib/api/support'
import { Alert, Button, Field, Input, Textarea } from '@/components/ui'
import { useSupportTickets } from '@/features/account/useSupportTickets'
import type { Lang } from '@/types/content'

const CAT_LABEL: Record<string, (lang: Lang) => string> = {
  technical: (lang) => (lang === 'ru' ? 'техническая проблема' : 'technical'),
  billing: (lang) => (lang === 'ru' ? 'оплата' : 'billing'),
  content: (lang) => (lang === 'ru' ? 'контент' : 'content'),
  account: (lang) => (lang === 'ru' ? 'аккаунт' : 'account'),
  feature: (lang) => (lang === 'ru' ? 'предложение' : 'feature request'),
  other: (lang) => (lang === 'ru' ? 'другое' : 'other'),
}

export function SupportSection(props: { lang: Lang; isAuthenticated: () => boolean }) {
  const support = useSupportTickets(props.isAuthenticated)
  const [catOpen, setCatOpen] = createSignal(false)
  let catRef: HTMLDivElement | undefined

  function handleCatOutside(event: PointerEvent) {
    const node = event.target as Node | null
    if (!node || !catRef) return
    if (!catRef.contains(node)) setCatOpen(false)
  }

  onMount(() => {
    window.addEventListener('pointerdown', handleCatOutside)
  })
  onCleanup(() => {
    window.removeEventListener('pointerdown', handleCatOutside)
  })

  function toggleOpen() {
    support.setOpen(!support.open())
    void support.loadTickets()
  }

  return (
    <section class="account-support">
      <div class="account-support-header">
        <h2>{props.lang === 'ru' ? 'поддержка' : 'support'}</h2>
        <Button onClick={toggleOpen}>
          {support.open()
            ? props.lang === 'ru'
              ? 'закрыть'
              : 'close'
            : props.lang === 'ru'
              ? 'создать тикет'
              : 'new ticket'}
        </Button>
      </div>
      <Show when={support.open()}>
        <div class="support-form">
          <Field label={props.lang === 'ru' ? 'категория' : 'category'}>
            <div ref={catRef} class="lofi-dropdown">
              <button type="button" class="form-input lofi-dropdown-trigger" onClick={() => setCatOpen(!catOpen())}>
                <span>{CAT_LABEL[support.category()]?.(props.lang) ?? support.category()}</span>
                <span class="lofi-dropdown-arrow">{catOpen() ? '▲' : '▼'}</span>
              </button>
              <Show when={catOpen()}>
                <div class="lofi-dropdown-menu">
                  <For each={SUPPORT_CATEGORIES}>
                    {(category) => (
                      <button
                        type="button"
                        class={`lofi-dropdown-option${support.category() === category ? ' is-selected' : ''}`}
                        onClick={() => {
                          support.setCategory(category)
                          setCatOpen(false)
                        }}
                      >
                        {CAT_LABEL[category]?.(props.lang) ?? category}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Field>
          <Field label={props.lang === 'ru' ? 'тема' : 'subject'}>
            <Input value={support.subject()} onInput={(event) => support.setSubject(event.currentTarget.value)} />
          </Field>
          <Field label={props.lang === 'ru' ? 'сообщение' : 'message'}>
            <Textarea
              rows={5}
              value={support.message()}
              onInput={(event) => support.setMessage(event.currentTarget.value)}
            />
          </Field>
          <div class="auth-actions">
            <Button loading={support.status() === 'loading'} onClick={() => void support.submit()}>
              {props.lang === 'ru' ? 'отправить' : 'submit'}
            </Button>
          </div>
          <Show when={support.status() === 'error'}>
            <Alert tone="error">{support.statusMessage()}</Alert>
          </Show>
          <Show when={support.status() === 'success'}>
            <Alert tone="success">{props.lang === 'ru' ? 'тикет создан' : 'ticket created'}</Alert>
          </Show>
        </div>
      </Show>
      <Show when={support.tickets().length > 0}>
        <div class="support-ticket-list">
          <For each={support.tickets()}>
            {(ticket) => (
              <div class="support-ticket-card">
                <div class="order-card-top">
                  <strong>
                    #{ticket.id} {ticket.subject}
                  </strong>
                  <span
                    class={`order-status ${ticket.status === 'open' || ticket.status === 'in_progress' ? 'shop-status-available' : ''}`}
                  >
                    {ticket.status}
                  </span>
                </div>
                <div class="order-card-meta">
                  <span>{ticket.category}</span>
                  <span>{new Date(ticket.createdAt).toLocaleDateString()}</span>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
