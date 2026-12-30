import { Match, Show, Suspense, Switch, createMemo, createSignal, lazy, onCleanup, onMount } from 'solid-js'
import { ArrowUp } from 'lucide-solid'
import { getPageMarkdown } from './lib/pages'
import { renderSimpleMarkdown } from './lib/simpleMarkdown'
import { formatCount, safeDecodeTag } from './lib/router'
import { NowPlayingBar } from './components/now-playing-bar'
import { PipPlayer } from './components/pip-player'
import { SiteFooter } from './components/site-footer'
import { PageSkeleton } from './components/skeleton'
import { SiteSettingsMenu } from './components/site-settings-menu'
import { XsnowOverlay } from './components/xsnow-overlay'
import { SettingsIcon } from './components/inline-icons'
import { isSnowActive } from './lib/site-settings'
import { LoadingState } from './components/ui'
import { useCart } from './hooks/useCart'
import { useLocale } from './hooks/useLocale'
import { usePublicConfig } from './hooks/usePublicConfig'
import { useRouter } from './hooks/useRouter'
import { useSession } from './hooks/useSession'
import { useSiteSettings } from './hooks/useSiteSettings'

const AdminPanel = lazy(() => import('./components/admin-panel').then((m) => ({ default: m.AdminPanel })))
const ShopProductPage = lazy(() => import('./components/pages/shop').then((m) => ({ default: m.ShopProductPage })))
const CartPage = lazy(() => import('./components/pages/cart').then((m) => ({ default: m.CartPage })))
const AccountPage = lazy(() => import('./components/pages/account').then((m) => ({ default: m.AccountPage })))
const MusicTagPage = lazy(() => import('./components/pages/music').then((m) => ({ default: m.MusicTagPage })))
const ReleasePage = lazy(() => import('./components/pages/music').then((m) => ({ default: m.ReleasePage })))
const NewsPost = lazy(() => import('./components/pages/news').then((m) => ({ default: m.NewsPost })))
const BlogPost = lazy(() => import('./components/pages/blog').then((m) => ({ default: m.BlogPost })))
const GalleryEntryPage = lazy(() => import('./components/pages/gallery').then((m) => ({ default: m.GalleryEntryPage })))
const VideoEntryPage = lazy(() => import('./components/pages/videos').then((m) => ({ default: m.VideoEntryPage })))
const OssMigrationWizard = lazy(() =>
  import('./components/oss-migrator').then((m) => ({ default: m.OssMigrationWizard })),
)
const ServerProjectPage = lazy(() =>
  import('./components/pages/server-project').then((m) => ({ default: m.ServerProjectPage })),
)
const MidiverbPage = lazy(() => import('./components/pages/midiverb').then((m) => ({ default: m.MidiverbPage })))
const MyArtsPage = lazy(() => import('./components/pages/my-arts').then((m) => ({ default: m.MyArtsPage })))
const GiveMoneyPage = lazy(() => import('./components/pages/give-money').then((m) => ({ default: m.GiveMoneyPage })))
const MediaSpacePage = lazy(() => import('./components/pages/media-space').then((m) => ({ default: m.MediaSpacePage })))
const NotFoundPage = lazy(() => import('./components/pages/not-found').then((m) => ({ default: m.NotFoundPage })))
// Routes below ship in the prerendered cache. Home stays eager (it is the
// LCP/CLS-critical page): its module must be in memory for hydration to claim
// the SSR markup on /. Music/news keep eager imports too (their modules are
// shared with lazy siblings and hydration of shared-chunk SSR markup silently
// drops the main content). Dedicated chunks hydrate cleanly, so they stay
// lazy with per-route modulepreload.
import { HomePage } from './components/pages/home'
import { MusicPage } from './components/pages/music'

function BackToTop() {
  const [visible, setVisible] = createSignal(false)
  onMount(() => {
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      setVisible(window.scrollY > 240 && max > 480)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    onCleanup(() => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    })
  })
  return (
    <Show when={visible()}>
      <button
        type="button"
        class="control-btn back-to-top-btn"
        aria-label="back to top"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </button>
    </Show>
  )
}

function App() {
  const router = useRouter()
  const {
    lang,
    route,
    navigate,
    isAccountRoute,
    isCartRoute,
    isAdminRoute,
    isMusicRoute,
  } = router
  const locale = useLocale(lang)
  const { dict, copy, mainTitle } = locale
  const session = useSession()
  const settings = useSiteSettings()
  const { publicConfig, refreshPublicConfig } = usePublicConfig()
  const cart = useCart()
  const snowActive = createMemo(() => isSnowActive(settings.settings()))

  const pageHtml = createMemo(() => {
    if (route() === 'legal' || route() === 'contact' || route() === 'git') {
      return renderSimpleMarkdown(getPageMarkdown(lang(), route() as 'legal' | 'contact' | 'git'))
    }
    return ''
  })


  return (
    <Show
      when={dict()}
      fallback={
        <div class="container">
          <main class="content">
            <PageSkeleton route={route()} />
          </main>
        </div>
      }
    >
      {(d) => (
        <Show
          when={publicConfig()}
          fallback={
            <div class="container">
              <main class="content">
                <PageSkeleton route={route()} />
              </main>
            </div>
          }
        >
          <div class="container page-layout">
            <div class="controls">
              <a
                class={`control-btn ${isAccountRoute() ? 'control-active' : ''}`}
                href="/account"
                onClick={(e) => navigate('/account', e)}
              >
                {copy().account}
              </a>
              <a
                class={`control-btn ${isCartRoute() ? 'control-active' : ''}`}
                href="/cart"
                onClick={(e) => navigate('/cart', e)}
              >{`${copy().cart} (${formatCount(cart.cartTotalItems())})`}</a>
              <button
                class={`control-btn control-gear${settings.settingsOpen() ? ' control-active' : ''}`}
                type="button"
                onClick={() => settings.setSettingsOpen((value) => !value)}
                aria-haspopup="dialog"
                aria-expanded={settings.settingsOpen()}
                aria-label={copy().settingsTitle}
                title={copy().settingsTitle}
                data-site-settings-trigger="true"
              >
                <SettingsIcon aria-hidden="true" />
              </button>
            </div>
            <Show when={settings.settingsOpen()}>
              <SiteSettingsMenu
                settings={settings.settings()}
                lang={lang()}
                copy={copy()}
                onPatch={settings.patchSettings}
                onClose={() => settings.setSettingsOpen(false)}
              />
            </Show>

            <header class="site-header">
              <div class="site-title">
                <a class="site-title-link" href="/" onClick={(e) => navigate('/', e)}>
                  <img
                    class="site-title-img"
                    src="/media/image/logos/site-pixel.png?v=3"
                    alt={mainTitle()}
                    width="64"
                    height="24"
                  />
                </a>
              </div>
            </header>

            <nav class="main-nav" aria-label="Primary">
              <ul>
                <li>
                  <a
                    class={route() === 'whois' ? 'nav-active' : ''}
                    href="/whois"
                    onClick={(e) => navigate('/whois', e)}
                  >
                    {'whois'}
                  </a>
                </li>
                <li>
                  <a
                    class={route().startsWith('arts') ? 'nav-active' : ''}
                    href="/arts/music"
                    onClick={(e) => navigate('/arts/music', e)}
                  >
                    {'my stuff'}
                  </a>
                </li>
                <li>
                  <a
                    class={route().startsWith('media-space') ? 'nav-active' : ''}
                    href="/media-space/news"
                    onClick={(e) => navigate('/media-space/news', e)}
                  >
                    {'media space'}
                  </a>
                </li>
                <li>
                  <a
                    class={route().startsWith('give-money') ? 'nav-active' : ''}
                    href="/give-money/merch"
                    onClick={(e) => navigate('/give-money/merch', e)}
                  >
                    {'give money to dtun'}
                  </a>
                </li>
              </ul>
            </nav>

            <main id="main-content" class="content" tabindex="-1">
              <Suspense fallback={<PageSkeleton route={route()} />}>
                <Switch>
                  <Match when={route() === 'whois'}>
                    <HomePage lang={lang()} navigate={navigate} />
                  </Match>

                  <Match when={route() === 'midiverb'}>
                    <MidiverbPage lang={lang()} />
                  </Match>

                  <Match when={route() === 'arts/music'}>
                    <MyArtsPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} initialTab="music" />
                  </Match>
                  <Match when={route() === 'arts/projects'}>
                    <MyArtsPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} initialTab="projects" />
                  </Match>
                  <Match when={route() === 'arts/radio'}>
                    <MyArtsPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} initialTab="radio" />
                  </Match>
                  <Match when={route() === 'arts/video'}>
                    <MyArtsPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} initialTab="video" />
                  </Match>
                  <Match when={route() === 'arts/gallery'}>
                    <MyArtsPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} initialTab="gallery" />
                  </Match>

                  <Match when={route() === 'give-money/merch'}>
                    <GiveMoneyPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      incrementCart={cart.incrementCart}
                      cartTotalItems={cart.cartTotalItems}
                      publicConfig={publicConfig()}
                      initialTab="merch"
                    />
                  </Match>

                  <Match when={route() === 'give-money/donate'}>
                    <GiveMoneyPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      incrementCart={cart.incrementCart}
                      cartTotalItems={cart.cartTotalItems}
                      publicConfig={publicConfig()}
                      initialTab="nothing"
                    />
                  </Match>

                  <Match when={route().startsWith('media-space/news/')}>
                    <NewsPost
                      lang={lang()}
                      slug={route().slice('media-space/news/'.length)}
                      navigate={navigate}
                      newsBack={copy().newsBack}
                    />
                  </Match>

                  <Match when={route().startsWith('media-space/blog/')}>
                    <BlogPost
                      lang={lang()}
                      slug={route().slice('media-space/blog/'.length)}
                      navigate={navigate}
                      blogBack={copy().blogBack}
                      artistName={publicConfig()?.websiteArtist ?? 'D7TUN6'}
                    />
                  </Match>

                  <Match when={route() === 'media-space/news' || route() === 'media-space/blog'}>
                    <MediaSpacePage
                      lang={lang()}
                      navigate={navigate}
                      navNews={d().nav.news}
                      navBlog={d().nav.blog}
                      initialTab={route() === 'media-space/blog' ? 'blog' : 'news'}
                    />
                  </Match>

                  <Match
                    when={
                      route() === 'legal' ||
                      route() === 'contact' ||
                      route() === 'git'
                    }
                  >
                    <article class="markdown-content" innerHTML={pageHtml()} />
                  </Match>

                  <Match when={route() === 'arts/projects/oss-migrator'}>
                    <OssMigrationWizard lang={lang()} />
                  </Match>

                  <Match when={route().startsWith('arts/projects/')}>
                    <ServerProjectPage
                      lang={lang()}
                      slug={route().slice('arts/projects/'.length)}
                      navigate={navigate}
                    />
                  </Match>

                  <Match
                    when={
                      (route() === 'arts/music' || route().startsWith('arts/music/')) &&
                      publicConfig()?.features?.releases === false
                    }
                  >
                    <div class="page-disabled">
                      <h2>{'Section disabled'}</h2>
                      <p>
                        {'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>

                  <Match when={route().startsWith('arts/music/tag/') && publicConfig()?.features?.releases !== false}>
                    <MusicTagPage
                      lang={lang()}
                      tag={safeDecodeTag(route().slice('arts/music/tag/'.length))}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                    />
                  </Match>

                  <Match when={route().startsWith('arts/music/') && publicConfig()?.features?.releases !== false}>
                    <ReleasePage
                      lang={lang()}
                      slug={route().slice('arts/music/'.length)}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                    />
                  </Match>

                  <Match when={route() === 'analogue'}>
                    <MusicPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} collection="analogue" />
                  </Match>

                  <Match when={route().startsWith('analogue/')}>
                    <ReleasePage
                      lang={lang()}
                      slug={route().slice('analogue/'.length)}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                      collection="analogue"
                    />
                  </Match>

                  <Match when={route() === 'exethyl'}>
                    <MusicPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} collection="exethyl" />
                  </Match>

                  <Match when={route().startsWith('exethyl/')}>
                    <ReleasePage
                      lang={lang()}
                      slug={route().slice('exethyl/'.length)}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                      collection="exethyl"
                    />
                  </Match>

                  <Match when={route() === 'unreleases'}>
                    <MusicPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} collection="unreleases" />
                  </Match>

                  <Match when={route().startsWith('unreleases/')}>
                    <ReleasePage
                      lang={lang()}
                      slug={route().slice('unreleases/'.length)}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                      collection="unreleases"
                    />
                  </Match>

                  <Match when={route().startsWith('arts/gallery/') && publicConfig()?.features?.gallery === false}>
                    <div class="page-disabled">
                      <h2>{'Section disabled'}</h2>
                      <p>
                        {'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route().startsWith('arts/gallery/') && publicConfig()?.features?.gallery !== false}>
                    <GalleryEntryPage
                      lang={lang()}
                      slug={route().slice('arts/gallery/'.length)}
                      navigate={navigate}
                      back={copy().galleryBack}
                    />
                  </Match>

                  <Match when={route().startsWith('arts/video/') && publicConfig()?.features?.video === false}>
                    <div class="page-disabled">
                      <h2>{'Section disabled'}</h2>
                      <p>
                        {'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route().startsWith('arts/video/') && publicConfig()?.features?.video !== false}>
                    <VideoEntryPage
                      lang={lang()}
                      slug={route().slice('arts/video/'.length)}
                      navigate={navigate}
                      back={copy().videoBack}
                    />
                  </Match>

                  <Match
                    when={
                      (route() === 'give-money/merch' || route().startsWith('give-money/merch/')) &&
                      publicConfig()?.features?.shop === false
                    }
                  >
                    <div class="page-disabled">
                      <h2>{'Section disabled'}</h2>
                      <p>
                        {'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>

                  <Match when={route().startsWith('give-money/merch/') && publicConfig()?.features?.shop !== false}>
                    <ShopProductPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      slug={route().slice('give-money/merch/'.length)}
                      incrementCart={cart.incrementCart}
                      cartTotalItems={cart.cartTotalItems}
                    />
                  </Match>

                  <Match when={isCartRoute() && publicConfig()?.features?.cart === false}>
                    <div class="page-disabled">
                      <h2>
                        {'Orders temporarily unavailable'}
                      </h2>
                      <p>{'Please try again later.'}</p>
                    </div>
                  </Match>
                  <Match when={isCartRoute() && publicConfig()?.features?.cart !== false}>
                    <CartPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      session={session.session}
                      cart={cart.cart}
                      setCart={cart.setCart}
                      setOrders={session.setOrders}
                    />
                  </Match>

                  <Match when={isAccountRoute() && publicConfig()?.features?.account === false}>
                    <div class="page-disabled">
                      <h2>{'Section disabled'}</h2>
                      <p>
                        {'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={isAccountRoute() && publicConfig()?.features?.account !== false}>
                    <AccountPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      session={session.session}
                      setSession={session.setSession}
                      setIsAdmin={session.setIsAdmin}
                      orders={session.orders}
                    />
                  </Match>

                  <Match when={isAdminRoute()}>
                    <h1>{copy().adminTitle}</h1>
                    <Suspense fallback={<LoadingState label="Loading admin…" />}>
                      <AdminPanel
                        lang={lang()}
                        isAdmin={session.isAdmin}
                        setIsAdmin={session.setIsAdmin}
                        adminProfileEmail={session.adminProfileEmail}
                        setAdminProfileEmail={session.setAdminProfileEmail}
                        publicConfig={publicConfig}
                        isAdminRoute={isAdminRoute}
                        refreshPublicConfig={refreshPublicConfig}
                        sections={session.sections}
                        setAdminSections={session.setAdminSections}
                      />
                    </Suspense>
                  </Match>

                  <Match when={true}>
                    <NotFoundPage lang={lang()} path={route()} navigate={navigate} />
                  </Match>
                </Switch>
              </Suspense>
            </main>
            <SiteFooter />
            <NowPlayingBar isMusicRoute={isMusicRoute()} />
            <PipPlayer navigate={navigate} />
            <BackToTop />
            <XsnowOverlay active={snowActive()} tier={settings.settings().tier} />
          </div>
        </Show>
      )}
    </Show>
  )
}

export default App
