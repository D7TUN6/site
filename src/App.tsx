import { Match, Show, Suspense, Switch, createMemo, lazy } from 'solid-js'
import { getPageMarkdown } from './lib/pages'
import { renderSimpleMarkdown } from './lib/simpleMarkdown'
import { buildLanguageHref, formatCount, safeDecodeTag } from './lib/router'
import { NowPlayingBar } from './components/now-playing-bar'
import { SiteFooter } from './components/site-footer'
import { PageSkeleton } from './components/skeleton'
import { SiteSettingsMenu } from './components/site-settings-menu'
import { SettingsIcon } from './components/inline-icons'
import { LoadingState } from './components/ui'
import { useCart } from './hooks/useCart'
import { useLocale } from './hooks/useLocale'
import { usePublicConfig } from './hooks/usePublicConfig'
import { useRouter } from './hooks/useRouter'
import { useSession } from './hooks/useSession'
import { useSiteSettings } from './hooks/useSiteSettings'

const AdminPanel = lazy(() => import('./components/admin-panel').then((m) => ({ default: m.AdminPanel })))
const ShopPage = lazy(() => import('./components/pages/shop').then((m) => ({ default: m.ShopPage })))
const ShopProductPage = lazy(() => import('./components/pages/shop').then((m) => ({ default: m.ShopProductPage })))
const CartPage = lazy(() => import('./components/pages/cart').then((m) => ({ default: m.CartPage })))
const AccountPage = lazy(() => import('./components/pages/account').then((m) => ({ default: m.AccountPage })))
const MusicTagPage = lazy(() => import('./components/pages/music').then((m) => ({ default: m.MusicTagPage })))
const ReleasePage = lazy(() => import('./components/pages/music').then((m) => ({ default: m.ReleasePage })))
const NewsPost = lazy(() => import('./components/pages/news').then((m) => ({ default: m.NewsPost })))
const BlogIndex = lazy(() => import('./components/pages/blog').then((m) => ({ default: m.BlogIndex })))
const BlogPost = lazy(() => import('./components/pages/blog').then((m) => ({ default: m.BlogPost })))
const GalleryPage = lazy(() => import('./components/pages/gallery').then((m) => ({ default: m.GalleryPage })))
const GalleryEntryPage = lazy(() => import('./components/pages/gallery').then((m) => ({ default: m.GalleryEntryPage })))
const VideoPage = lazy(() => import('./components/pages/videos').then((m) => ({ default: m.VideoPage })))
const VideoEntryPage = lazy(() => import('./components/pages/videos').then((m) => ({ default: m.VideoEntryPage })))
const RadioPage = lazy(() => import('./components/pages/radio').then((m) => ({ default: m.RadioPage })))
const OssMigrationWizard = lazy(() =>
  import('./components/oss-migrator').then((m) => ({ default: m.OssMigrationWizard })),
)
const NotFoundPage = lazy(() => import('./components/pages/not-found').then((m) => ({ default: m.NotFoundPage })))
// Routes below ship in the prerendered cache. Home stays eager (it is the
// LCP/CLS-critical page): its module must be in memory for hydration to claim
// the SSR markup on /. Music/news keep eager imports too (their modules are
// shared with lazy siblings and hydration of shared-chunk SSR markup silently
// drops the main content). Projects/special/links are dedicated chunks that
// hydrate cleanly, so they stay lazy with per-route modulepreload.
const ProjectsIndex = lazy(() => import('./components/projects-index').then((m) => ({ default: m.ProjectsIndex })))
const SpecialPage = lazy(() => import('./components/pages/special').then((m) => ({ default: m.SpecialPage })))
import { HomePage } from './components/pages/home'
import { MusicPage } from './components/pages/music'
import { NewsIndex } from './components/pages/news'
const LinksPage = lazy(() => import('./components/pages/links').then((m) => ({ default: m.LinksPage })))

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
    isNewsRoute,
    isBlogRoute,
    isShopRoute,
  } = router
  const locale = useLocale(lang)
  const { dict, copy, mainTitle } = locale
  const session = useSession()
  const settings = useSiteSettings()
  const { publicConfig, refreshPublicConfig } = usePublicConfig()
  const cart = useCart()

  const pageHtml = createMemo(() => {
    if (
      route() === 'main' ||
      route() === 'bio' ||
      route() === 'legal' ||
      route() === 'contact' ||
      route() === 'git' ||
      route() === 'donate'
    ) {
      return renderSimpleMarkdown(
        getPageMarkdown(lang(), route() as 'main' | 'bio' | 'links' | 'legal' | 'contact' | 'git' | 'donate'),
      )
    }
    return ''
  })

  function selectLanguage(target: 'en' | 'ru') {
    navigate(buildLanguageHref(target, route()))
  }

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
                href={`/${lang()}/account`}
                onClick={(e) => navigate(`/${lang()}/account`, e)}
              >
                {copy().account}
              </a>
              <a
                class={`control-btn ${isCartRoute() ? 'control-active' : ''}`}
                href={`/${lang()}/cart`}
                onClick={(e) => navigate(`/${lang()}/cart`, e)}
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
                onSelectLang={selectLanguage}
                onClose={() => settings.setSettingsOpen(false)}
              />
            </Show>

            <header class="site-header">
              <div class="site-title">
                <a class="site-title-link" href={`/${lang()}`} onClick={(e) => navigate(`/${lang()}`, e)}>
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
                    class={route() === 'main' ? 'nav-active' : ''}
                    href={`/${lang()}`}
                    onClick={(e) => navigate(`/${lang()}`, e)}
                  >
                    {d().nav.main}
                  </a>
                </li>
                <li>
                  <a
                    class={route() === 'bio' ? 'nav-active' : ''}
                    href={`/${lang()}/bio`}
                    onClick={(e) => navigate(`/${lang()}/bio`, e)}
                  >
                    {d().nav.bio}
                  </a>
                </li>
                <Show when={publicConfig()?.features?.releases !== false}>
                  <li>
                    <a
                      class={isMusicRoute() ? 'nav-active' : ''}
                      href={`/${lang()}/music`}
                      onClick={(e) => navigate(`/${lang()}/music`, e)}
                    >
                      {d().nav.music}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.news !== false}>
                  <li>
                    <a
                      class={isNewsRoute() ? 'nav-active' : ''}
                      href={`/${lang()}/news`}
                      onClick={(e) => navigate(`/${lang()}/news`, e)}
                    >
                      {d().nav.news}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.blog !== false}>
                  <li>
                    <a
                      class={isBlogRoute() ? 'nav-active' : ''}
                      href={`/${lang()}/blog`}
                      onClick={(e) => navigate(`/${lang()}/blog`, e)}
                    >
                      {d().nav.blog}
                    </a>
                  </li>
                </Show>
                <li>
                  <a
                    class={route() === 'links' ? 'nav-active' : ''}
                    href={`/${lang()}/links`}
                    onClick={(e) => navigate(`/${lang()}/links`, e)}
                  >
                    {d().nav.links}
                  </a>
                </li>
                <li>
                  <a
                    class={route() === 'donate' ? 'nav-active' : ''}
                    href={`/${lang()}/donate`}
                    onClick={(e) => navigate(`/${lang()}/donate`, e)}
                  >
                    {d().nav.donate}
                  </a>
                </li>
                <Show when={publicConfig()?.features?.projects !== false}>
                  <li>
                    <a
                      class={route() === 'projects' || route().startsWith('projects/') ? 'nav-active' : ''}
                      href={`/${lang()}/projects`}
                      onClick={(e) => navigate(`/${lang()}/projects`, e)}
                    >
                      {d().nav.projects}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.gallery !== false}>
                  <li>
                    <a
                      class={route() === 'gallery' || route().startsWith('gallery/') ? 'nav-active' : ''}
                      href={`/${lang()}/gallery`}
                      onClick={(e) => navigate(`/${lang()}/gallery`, e)}
                    >
                      {d().nav.gallery}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.video !== false}>
                  <li>
                    <a
                      class={route() === 'video' || route().startsWith('video/') ? 'nav-active' : ''}
                      href={`/${lang()}/video`}
                      onClick={(e) => navigate(`/${lang()}/video`, e)}
                    >
                      {d().nav.video}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.radio !== false}>
                  <li>
                    <a
                      class={route() === 'radio' ? 'nav-active' : ''}
                      href={`/${lang()}/radio`}
                      onClick={(e) => navigate(`/${lang()}/radio`, e)}
                    >
                      {d().nav.radio}
                    </a>
                  </li>
                </Show>
                <Show when={publicConfig()?.features?.shop !== false}>
                  <li>
                    <a
                      class={isShopRoute() ? 'nav-active' : ''}
                      href={`/${lang()}/shop`}
                      onClick={(e) => navigate(`/${lang()}/shop`, e)}
                    >
                      {d().nav.shop}
                    </a>
                  </li>
                </Show>
                <li>
                  <a
                    class={route() === 'special' ? 'nav-active' : ''}
                    href={`/${lang()}/special`}
                    onClick={(e) => navigate(`/${lang()}/special`, e)}
                  >
                    {d().nav.special}
                  </a>
                </li>
              </ul>
            </nav>

            <main id="main-content" class="content" tabindex="-1">
              <Suspense fallback={<PageSkeleton route={route()} />}>
                <Switch>
                  <Match when={route() === 'main'}>
                    <HomePage lang={lang()} navigate={navigate} />
                  </Match>

                  <Match when={route() === 'links'}>
                    <LinksPage lang={lang()} />
                  </Match>

                  <Match
                    when={
                      route() === 'bio' ||
                      route() === 'legal' ||
                      route() === 'contact' ||
                      route() === 'git' ||
                      route() === 'donate'
                    }
                  >
                    <article class="markdown-content" innerHTML={pageHtml()} />
                  </Match>

                  <Match when={route() === 'special'}>
                    <SpecialPage lang={lang()} />
                  </Match>

                  <Match when={route() === 'projects'}>
                    <ProjectsIndex lang={lang()} navigate={navigate} />
                  </Match>

                  <Match when={route() === 'projects/oss-migrator'}>
                    <OssMigrationWizard lang={lang()} />
                  </Match>

                  <Match when={isMusicRoute() && publicConfig()?.features?.releases === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route() === 'music' && publicConfig()?.features?.releases !== false}>
                    <MusicPage lang={lang()} navigate={navigate} publicConfig={publicConfig()} />
                  </Match>

                  <Match when={route().startsWith('music/tag/') && publicConfig()?.features?.releases !== false}>
                    <MusicTagPage
                      lang={lang()}
                      tag={safeDecodeTag(route().slice('music/tag/'.length))}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                    />
                  </Match>

                  <Match when={route().startsWith('music/') && publicConfig()?.features?.releases !== false}>
                    <ReleasePage
                      lang={lang()}
                      slug={route().replace('music/', '')}
                      navigate={navigate}
                      musicBack={copy().musicBack}
                    />
                  </Match>

                  <Match when={route() === 'news'}>
                    <NewsIndex lang={lang()} navigate={navigate} navNews={d().nav.news} />
                  </Match>

                  <Match when={route().startsWith('news/')}>
                    <NewsPost
                      lang={lang()}
                      slug={route().replace('news/', '')}
                      navigate={navigate}
                      newsBack={copy().newsBack}
                    />
                  </Match>

                  <Match when={route() === 'blog'}>
                    <BlogIndex lang={lang()} navigate={navigate} navBlog={d().nav.blog} />
                  </Match>

                  <Match when={route().startsWith('blog/')}>
                    <BlogPost
                      lang={lang()}
                      slug={route().replace('blog/', '')}
                      navigate={navigate}
                      blogBack={copy().blogBack}
                      artistName={publicConfig()?.websiteArtist ?? 'D7TUN6'}
                    />
                  </Match>

                  <Match when={route() === 'gallery' && publicConfig()?.features?.gallery === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route() === 'gallery' && publicConfig()?.features?.gallery !== false}>
                    <GalleryPage lang={lang()} navigate={navigate} />
                  </Match>

                  <Match when={route().startsWith('gallery/') && publicConfig()?.features?.gallery === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route().startsWith('gallery/') && publicConfig()?.features?.gallery !== false}>
                    <GalleryEntryPage
                      lang={lang()}
                      slug={route().replace('gallery/', '')}
                      navigate={navigate}
                      back={copy().galleryBack}
                    />
                  </Match>

                  <Match when={route() === 'video' && publicConfig()?.features?.video === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route() === 'video' && publicConfig()?.features?.video !== false}>
                    <VideoPage lang={lang()} navigate={navigate} />
                  </Match>

                  <Match when={route().startsWith('video/') && publicConfig()?.features?.video === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route().startsWith('video/') && publicConfig()?.features?.video !== false}>
                    <VideoEntryPage
                      lang={lang()}
                      slug={route().replace('video/', '')}
                      navigate={navigate}
                      back={copy().videoBack}
                    />
                  </Match>

                  <Match when={route() === 'radio' && publicConfig()?.features?.radio === false}>
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route() === 'radio' && publicConfig()?.features?.radio !== false}>
                    <RadioPage lang={lang()} />
                  </Match>

                  <Match
                    when={
                      (route() === 'shop' || route().startsWith('shop/')) && publicConfig()?.features?.shop === false
                    }
                  >
                    <div class="page-disabled">
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
                      </p>
                    </div>
                  </Match>
                  <Match when={route() === 'shop' && publicConfig()?.features?.shop !== false}>
                    <ShopPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      incrementCart={cart.incrementCart}
                      cartTotalItems={cart.cartTotalItems}
                    />
                  </Match>

                  <Match when={route().startsWith('shop/') && publicConfig()?.features?.shop !== false}>
                    <ShopProductPage
                      lang={lang()}
                      copy={copy()}
                      navigate={navigate}
                      slug={route().replace('shop/', '')}
                      incrementCart={cart.incrementCart}
                      cartTotalItems={cart.cartTotalItems}
                    />
                  </Match>

                  <Match when={isCartRoute() && publicConfig()?.features?.cart === false}>
                    <div class="page-disabled">
                      <h2>
                        {lang() === 'ru' ? 'Оформление заказов временно недоступно' : 'Orders temporarily unavailable'}
                      </h2>
                      <p>{lang() === 'ru' ? 'Пожалуйста, попробуйте позже.' : 'Please try again later.'}</p>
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
                      <h2>{lang() === 'ru' ? 'Раздел отключён' : 'Section disabled'}</h2>
                      <p>
                        {lang() === 'ru'
                          ? 'Этот раздел временно недоступен.'
                          : 'This section is temporarily unavailable.'}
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
          </div>
        </Show>
      )}
    </Show>
  )
}

export default App
