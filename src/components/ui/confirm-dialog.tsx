import { Show, type JSX } from 'solid-js'
import { Portal } from 'solid-js/web'

export type ConfirmDialogProps = {
  open: boolean
  title?: string
  message: JSX.Element
  confirmLabel: string
  cancelLabel: string
  danger?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog(props: ConfirmDialogProps) {
  return (
    <Show when={props.open}>
      <Portal>
        <div class="ui-modal-backdrop" role="presentation" onClick={() => props.onCancel()}>
          <div
            class="ui-modal"
            role="dialog"
            aria-modal="true"
            aria-label={props.title ?? 'Confirm action'}
            onClick={(event) => event.stopPropagation()}
          >
            <Show when={props.title}>
              <h2 class="ui-modal-title">{props.title}</h2>
            </Show>
            <p class="ui-modal-text">{props.message}</p>
            <div class="ui-modal-actions">
              <button
                type="button"
                class="ui-btn ui-btn--secondary"
                onClick={() => props.onCancel()}
                disabled={props.busy}
              >
                {props.cancelLabel}
              </button>
              <button
                type="button"
                classList={{ 'ui-btn': true, 'ui-btn--danger': props.danger }}
                onClick={() => props.onConfirm()}
                disabled={props.busy}
              >
                {props.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </Portal>
    </Show>
  )
}
