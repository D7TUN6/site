import { createEffect, createMemo, createSignal, onCleanup, onMount } from 'solid-js'
import { canonicalRoutePath, parsePathname, resolvePageTitle } from '@/lib/router'
import { syncRouteMeta } from '@/lib/seo'

export function useRouter() {
  const [path, setPath] = createSignal(window.location.pathname)
  const parsed = createMemo(() => parsePathname(path()))
  const lang = createMemo(() => parsed().lang)
  const route = createMemo(() => parsed().route)

  onMount(() => {
    const syncFromWindow = () => {
      const current = window.location.pathname + window.location.search + window.location.hash
      const canonical = canonicalRoutePath(current)
      if (canonical !== current) {
        window.history.replaceState(window.history.state, '', canonical)
      }
      setPath(window.location.pathname)
    }
    syncFromWindow()
    const onPop = () => syncFromWindow()
    window.addEventListener('popstate', onPop)
    onCleanup(() => window.removeEventListener('popstate', onPop))
  })

  createEffect(() => {
    document.title = resolvePageTitle(route(), lang())
    syncRouteMeta(route())
  })

  function navigate(href: string, event?: MouseEvent) {
    event?.preventDefault()
    const target = canonicalRoutePath(href)
    if (target === window.location.pathname + window.location.search + window.location.hash) return
    window.history.pushState({}, '', target)
    setPath(window.location.pathname)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const isMusicRoute = createMemo(() => {
    const r = route()
    return (
      r === 'music' ||
      r.startsWith('music/') ||
      r === 'arts/music' ||
      r.startsWith('arts/music/') ||
      r === 'analogue' ||
      r.startsWith('analogue/') ||
      r === 'exethyl' ||
      r.startsWith('exethyl/') ||
      r === 'unreleases' ||
      r.startsWith('unreleases/')
    )
  })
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
    isAccountRoute,
    isCartRoute,
    isAdminRoute,
  }
}
