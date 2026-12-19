import { createMemo, createSignal, onMount, type Accessor } from 'solid-js'
import { getPublicConfig } from '@/lib/api/config'
import { createOrder, getMyOrders, type OrderSummary } from '@/lib/api/orders'
import { createYookassaPayment } from '@/lib/api/payments'
import type { PickupPoint } from '@/lib/api/shipping'
import { getAllShopProducts } from '@/lib/shop'
import type { AuthState } from '@/types/auth'
import type { Lang } from '@/types/content'
import type { CartItem, ShopProduct } from '@/types/shop'
import type { UiSelectOption } from '@/components/ui-select'

export type CheckoutProvider = 'custom' | 'cdek' | 'russian_post' | 'ozon' | 'avito'
export type CheckoutStatus = 'idle' | 'loading' | 'success' | 'error'

type CheckoutOptions = {
  lang: Accessor<Lang>
  session: Accessor<AuthState>
  cart: Accessor<CartItem[]>
  setCart: (items: CartItem[] | ((prev: CartItem[]) => CartItem[])) => void
  setOrders: (orders: OrderSummary[]) => void
  navigate: (href: string, event?: MouseEvent) => void
}

export function useCheckout(options: CheckoutOptions) {
  const shopProducts: ShopProduct[] = getAllShopProducts()
  const [returnUrl, setReturnUrl] = createSignal('')
  const [provider, setProvider] = createSignal<CheckoutProvider>('custom')
  const [pickup, setPickup] = createSignal('')
  const [comment, setComment] = createSignal('')
  const [status, setStatus] = createSignal<CheckoutStatus>('idle')
  const [message, setMessage] = createSignal('')
  const [orderId, setOrderId] = createSignal('')
  const [pickupPoint, setPickupPoint] = createSignal<PickupPoint | null>(null)
  const [paymentToken, setPaymentToken] = createSignal('')

  onMount(() => {
    void getPublicConfig()
      .then((config) => setReturnUrl(config.yookassa.returnUrl || window.location.href))
      .catch(() => setReturnUrl(window.location.href))
  })

  const cartLines = createMemo(() =>
    options.cart().map((item) => ({
      ...item,
      product: shopProducts.find((product) => product.slug === item.slug) ?? null,
    })),
  )

  const cartTotalValue = createMemo(() =>
    cartLines().reduce((sum, line) => sum + (line.product ? line.product.price.value * line.quantity : 0), 0),
  )

  const providerOptions = createMemo((): UiSelectOption[] => {
    const ru = options.lang() === ('ru' as string)
    return [
      { value: 'custom', label: ru ? 'другое' : 'other' },
      { value: 'cdek', label: 'CDEK' },
      { value: 'russian_post', label: ru ? 'Почта РФ' : 'Russian Post' },
      { value: 'ozon', label: 'Ozon' },
      { value: 'avito', label: 'Avito' },
    ]
  })

  function setCartQuantity(slug: string, quantity: number) {
    const normalized = Number.isFinite(quantity) ? Math.floor(quantity) : 0
    options.setCart((current) => {
      const next = current.filter((item) => item.slug !== slug)
      if (normalized > 0) next.push({ slug, quantity: normalized })
      return next
    })
  }

  function fail(nextMessage: string) {
    setStatus('error')
    setMessage(nextMessage)
  }

  async function placeOrder() {
    const lang = options.lang()
    if (!options.session().authenticated) {
      options.navigate(`/${lang}/account`)
      return
    }
    const pickupAddress = pickup().trim()
    if (!pickupAddress && provider() === 'custom') {
      fail(lang === ('ru' as string) ? 'Введите пункт выдачи' : 'Enter pickup point')
      return
    }
    if (provider() !== 'custom' && !pickupPoint()) {
      fail(lang === ('ru' as string) ? 'Выберите пункт выдачи на карте' : 'Pick a pickup point on map')
      return
    }
    const items = cartLines()
      .filter((line) => line.product)
      .map((line) => ({
        slug: line.slug,
        title: line.product!.title,
        unitAmount: line.product!.price.value,
        quantity: line.quantity,
      }))
    if (items.length === 0) {
      fail(lang === ('ru' as string) ? 'Корзина пустая' : 'Cart is empty')
      return
    }

    setStatus('loading')
    setMessage('')
    try {
      const created = await createOrder({
        shippingProvider: provider(),
        pickupPoint: provider() === 'custom' ? { provider: 'custom', address: pickupAddress } : pickupPoint(),
        comment: comment(),
        items,
      })
      setOrderId(created.orderId)
      setPaymentToken('')
      options.setCart([])
      setStatus('success')
      setMessage(lang === ('ru' as string) ? 'Заказ создан' : 'Order created')
      const fresh = await getMyOrders().catch(() => null)
      if (fresh?.orders) options.setOrders(fresh.orders)
      options.navigate(`/${lang}/account`)
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Checkout failed')
    }
  }

  async function payWithYookassa() {
    const lang = options.lang()
    try {
      const payment = await createYookassaPayment(orderId())
      setPaymentToken(payment.confirmationToken)
      setMessage(lang === ('ru' as string) ? 'Форма оплаты загружена' : 'Payment form loaded')
      setStatus('success')
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Payment create failed')
    }
  }

  function handlePaymentSuccess() {
    setMessage(options.lang() === ('ru' as string) ? 'Оплата прошла успешно' : 'Payment successful')
  }

  function handlePaymentFail() {
    setMessage(options.lang() === ('ru' as string) ? 'Оплата не завершена' : 'Payment not completed')
  }

  function handlePaymentError(nextMessage: string) {
    fail(nextMessage)
  }

  return {
    cartLines,
    cartTotalValue,
    provider,
    setProvider,
    providerOptions,
    pickup,
    setPickup,
    comment,
    setComment,
    status,
    message,
    orderId,
    pickupPoint,
    setPickupPoint,
    paymentToken,
    returnUrl,
    setCartQuantity,
    placeOrder,
    payWithYookassa,
    handlePaymentSuccess,
    handlePaymentFail,
    handlePaymentError,
  }
}
