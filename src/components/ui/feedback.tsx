import { Show, type JSX } from 'solid-js'

export type FeedbackTone = 'info' | 'success' | 'warning' | 'error'

export function Alert(props: {
  tone?: FeedbackTone
  class?: string
  role?: 'status' | 'alert'
  children: JSX.Element
  onDismiss?: () => void
}) {
  return (
    <div
      classList={{
        'ui-alert': true,
        [`ui-alert--${props.tone ?? 'info'}`]: true,
        [props.class ?? '']: Boolean(props.class),
      }}
      role={props.role ?? (props.tone === 'error' ? 'alert' : 'status')}
    >
      <div class="ui-alert__body">{props.children}</div>
      <Show when={props.onDismiss}>
        <button type="button" class="ui-alert__close" aria-label="Dismiss" onClick={() => props.onDismiss?.()}>
          ✕
        </button>
      </Show>
    </div>
  )
}

export function LoadingState(props: { label?: string; class?: string }) {
  return (
    <p classList={{ 'ui-loading': true, [props.class ?? '']: Boolean(props.class) }} role="status" aria-live="polite">
      {props.label ?? 'Loading…'}
    </p>
  )
}

export function ErrorState(props: { message?: string; onRetry?: () => void; class?: string }) {
  return (
    <div classList={{ 'ui-error-state': true, [props.class ?? '']: Boolean(props.class) }} role="alert">
      <p class="ui-message ui-message--error">{props.message ?? 'Something went wrong.'}</p>
      <Show when={props.onRetry}>
        <button type="button" class="ui-btn ui-btn--sm" onClick={() => props.onRetry?.()}>
          Retry
        </button>
      </Show>
    </div>
  )
}

export function EmptyState(props: { message: string; class?: string }) {
  return (
    <p classList={{ 'ui-empty': true, [props.class ?? '']: Boolean(props.class) }} role="status">
      {props.message}
    </p>
  )
}
