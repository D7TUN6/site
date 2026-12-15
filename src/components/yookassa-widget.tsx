import { createEffect, onCleanup } from 'solid-js'
import { loadYooKassaWidgetScript } from '@/lib/yookassaWidget'

import { toErrorMessage } from '@/lib/async-state'
type YooMoneyWidget = {
  render(containerId: string): void
  on?(event: 'success' | 'fail', callback: () => void): void
  destroy?(): void
}

export function YooKassaWidget(props: {
  confirmationToken: string
  returnUrl: string
  onSuccess: () => void
  onFail: () => void
  onError: (message: string) => void
}) {
  const containerId = `payment-form-${Math.random().toString(16).slice(2)}`

  createEffect(() => {
    const { confirmationToken, returnUrl, onSuccess, onFail, onError } = props
    let widget: YooMoneyWidget | undefined
    void loadYooKassaWidgetScript()
      .then(() => {
        const WidgetConstructor = window.YooMoneyCheckoutWidget as
          | (new (options: { confirmation_token: string; return_url: string }) => YooMoneyWidget)
          | undefined
        if (!WidgetConstructor) return onError('YooKassa widget is not available')
        const instance = new WidgetConstructor({ confirmation_token: confirmationToken, return_url: returnUrl })
        widget = instance
        instance.on?.('success', onSuccess)
        instance.on?.('fail', onFail)
        return Promise.resolve(instance.render(containerId))
      })
      .catch((error) => onError(toErrorMessage(error, 'Unable to load widget')))
    onCleanup(() => {
      try {
        widget?.destroy?.()
      } catch {
        console.warn('Failed to destroy YooKassa widget')
      }
    })
  })

  return (
    <div class="yookassa">
      <div id={containerId} class="yookassa-container" />
    </div>
  )
}
