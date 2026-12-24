import { createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js'
import { parsePathname, resolvePageTitle } from '@/lib/router'

export function useRouter() {
  const [path, setPath] = createSignal(window.location.pathname)
  const parsed = createMemo(() => parsePathname(path()))
  const lang = createMemo(() => parsed().lang)
  const route = createMemo(() => parsed().route)

  onMount(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    onCleanup(() => window.removeEventListener('popstate', onPop))
  })

  createEffect(() => {
    document.title = resolvePageTitle(route(), lang())
  })

  function navigate(href: string, event?: MouseEvent) {
    event?.preventDefault()
    if (href === window.location.pathname) return
    window.history.pushState({}, '', href)
    setPath(window.location.pathname)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const isMusicRoute = createMemo(() => {
    const r = route()
    return (
      r === 'music' ||
      r.startsWith('music/') ||
      r === 'arts' ||
      r === 'analogue' ||
      r.startsWith('analogue/') ||
      r === 'exethyl' ||
      r.startsWith('exethyl/') ||
      r === 'unreleases' ||
      r.startsWith('unreleases/')
    )
  })
  const isNewsRoute = createMemo(() => route() === 'news' || route().startsWith('news/'))
  const isBlogRoute = createMemo(() => route() === 'blog' || route().startsWith('blog/'))
  const isShopRoute = createMemo(() => route() === 'shop' || route().startsWith('shop/'))
  const isAccountRoute = createMemo(() => route() === 'account')
  const isCartRoute = createMemo(() => route() === 'cart')
  const isAdminRoute = createMemo(() => route() === 'admin')

  return {
    path,
    setPath,
    lang,
    route,
    navigate,
    isMusicRoute,
    isNewsRoute,
    isBlogRoute,
    isShopRoute,
    isAccountRoute,
    isCartRoute,
    isAdminRoute,
  }
}
