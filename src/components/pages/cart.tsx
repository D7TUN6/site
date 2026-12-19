import { For, Show } from 'solid-js'
import { formatShopMoney } from '@/lib/ruble'
import { cssUrl } from '@/lib/media'
import { PickupPointPicker } from '@/components/pickup-point-picker'
import { YooKassaWidget } from '@/components/yookassa-widget'
import { UiSelect } from '@/components/ui-select'
import { Alert, Button, Field, Input } from '@/components/ui'
import { useCheckout } from '@/features/shop/useCheckout'
import type { UiCopy } from '@/lib/uiText'
import type { Lang } from '@/types/content'
import type { CartItem } from '@/types/shop'
import type { AuthState } from '@/types/auth'
import type { OrderSummary } from '@/lib/api/orders'

export function CartPage(props: {
  lang: Lang
  copy: UiCopy
  navigate: (href: string, event?: MouseEvent) => void
  session: () => AuthState
  cart: () => CartItem[]
  setCart: (items: CartItem[] | ((prev: CartItem[]) => CartItem[])) => void
  setOrders: (orders: OrderSummary[]) => void
}) {
  const checkout = useCheckout({
    lang: () => props.lang,
    session: () => props.session(),
    cart: () => props.cart(),
    setCart: (...args) => props.setCart(...args),
    setOrders: (...args) => props.setOrders(...args),
    navigate: (...args) => props.navigate(...args),
  })

  return (
    <>
      <h1>{props.copy.cart}</h1>
      <Show
        when={checkout.cartLines().length > 0}
        fallback={
          <p class="cart-empty">
            {props.copy.cartEmpty}{' '}
            <a
              class="content-link-plain"
              href={`/${props.lang}/shop`}
              onClick={(event) => props.navigate(`/${props.lang}/shop`, event)}
            >
              {props.lang === ('ru' as string) ? 'в магазин' : 'to shop'}
            </a>
          </p>
        }
      >
        <section class="cart">
          <div class="cart-lines">
            <For each={checkout.cartLines()}>
              {(line) => (
                <div class="cart-line">
                  <a
                    class="cart-line-cover-link"
                    href={line.product ? `/${props.lang}/shop/${line.product.slug}` : '#'}
                    onClick={(event) =>
                      line.product && props.navigate(`/${props.lang}/shop/${line.product.slug}`, event)
                    }
                  >
                    <Show
                      when={line.product?.coverPreviewUrl || line.product?.coverUrl}
                      fallback={<div class="cart-line-cover" />}
                    >
                      <div
                        class="progressive-cover cart-line-cover"
                        style={{
                          'background-image': cssUrl(line.product?.coverPreviewUrl || line.product?.coverUrl || ''),
                        }}
                      >
                        <img
                          class="cart-line-cover-inner"
                          src={line.product?.coverUrl || line.product?.coverPreviewUrl || ''}
                          alt={line.product?.title || line.slug}
                          onLoad={(event) => event.currentTarget.classList.add('loaded')}
                        />
                      </div>
                    </Show>
                  </a>
                  <div class="cart-line-main">
                    <div class="cart-line-title">
                      <Show when={line.product}>
                        {(product) => (
                          <a
                            href={`/${props.lang}/shop/${product().slug}`}
                            onClick={(event) => props.navigate(`/${props.lang}/shop/${product().slug}`, event)}
                          >
                            {product().title}
                          </a>
                        )}
                      </Show>
                    </div>
                    <div class="cart-line-meta">
                      <div class="cart-line-price">
                        {line.product ? formatShopMoney(line.product.price, props.lang) : '--'}
                      </div>
                      <div
                        class="cart-line-qty"
                        role="group"
                        aria-label={props.lang === ('ru' as string) ? 'количество' : 'quantity'}
                      >
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={props.lang === ('ru' as string) ? 'уменьшить' : 'decrease'}
                          onClick={() => checkout.setCartQuantity(line.slug, line.quantity - 1)}
                        >
                          -
                        </Button>
                        <span>{line.quantity}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={props.lang === ('ru' as string) ? 'увеличить' : 'increase'}
                          onClick={() => checkout.setCartQuantity(line.slug, line.quantity + 1)}
                        >
                          +
                        </Button>
                        <button
                          type="button"
                          class="cart-remove"
                          onClick={() => checkout.setCartQuantity(line.slug, 0)}
                        >
                          {props.lang === ('ru' as string) ? 'удалить' : 'remove'}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div class="cart-line-total">
                    {line.product
                      ? formatShopMoney(
                          { currency: line.product.price.currency, value: line.product.price.value * line.quantity },
                          props.lang,
                        )
                      : '--'}
                  </div>
                </div>
              )}
            </For>
          </div>
          <div class="cart-summary">
            <div class="cart-total">
              <div class="cart-total-label">{props.copy.cartTotal}</div>
              <div class="cart-total-value">
                {formatShopMoney({ currency: 'RUB', value: checkout.cartTotalValue() }, props.lang)}
              </div>
            </div>
            <Button variant="secondary" onClick={() => props.setCart([])}>
              {props.copy.cartClear}
            </Button>
          </div>
          <section class="checkout">
            <h2 class="checkout-title">{props.lang === ('ru' as string) ? 'оформление' : 'checkout'}</h2>
            <div class="checkout-grid">
              <Field label={props.lang === ('ru' as string) ? 'доставка' : 'shipping'}>
                <UiSelect
                  modelValue={checkout.provider()}
                  options={checkout.providerOptions()}
                  ariaLabel={props.lang === ('ru' as string) ? 'доставка' : 'shipping'}
                  onChange={(value: string) => checkout.setProvider(value as ReturnType<typeof checkout.provider>)}
                />
              </Field>
              <Field label={props.lang === ('ru' as string) ? 'пункт выдачи / адрес' : 'pickup point / address'}>
                <Input value={checkout.pickup()} onInput={(event) => checkout.setPickup(event.currentTarget.value)} />
              </Field>
              <Field label={props.lang === ('ru' as string) ? 'комментарий' : 'comment'}>
                <Input value={checkout.comment()} onInput={(event) => checkout.setComment(event.currentTarget.value)} />
              </Field>
            </div>
            <Show when={checkout.status() === 'error'}>
              <Alert tone="error">{checkout.message()}</Alert>
            </Show>
            <Show when={checkout.status() === 'success'}>
              <Alert tone="success">{checkout.message()}</Alert>
            </Show>
            <Show when={checkout.provider() !== 'custom'}>
              <PickupPointPicker
                lang={props.lang}
                provider={checkout.provider()}
                city={checkout.pickup()}
                value={checkout.pickupPoint()}
                onChange={checkout.setPickupPoint}
              />
            </Show>
            <div class="checkout-actions">
              <Button
                loading={checkout.status() === 'loading'}
                disabled={!props.session().authenticated}
                onClick={() => void checkout.placeOrder()}
              >
                {props.lang === ('ru' as string) ? 'оформить заказ' : 'place order'}
              </Button>
            </div>

            <Show when={checkout.orderId()}>
              <div class="checkout-actions">
                <Button onClick={() => void checkout.payWithYookassa()}>
                  {props.lang === ('ru' as string) ? 'оплатить ЮKassa' : 'pay with YooKassa'}
                </Button>
              </div>
            </Show>
            <Show when={checkout.paymentToken()}>
              <YooKassaWidget
                confirmationToken={checkout.paymentToken()}
                returnUrl={checkout.returnUrl() || window.location.href}
                onSuccess={checkout.handlePaymentSuccess}
                onFail={checkout.handlePaymentFail}
                onError={checkout.handlePaymentError}
              />
            </Show>
          </section>
        </section>
      </Show>
    </>
  )
}
