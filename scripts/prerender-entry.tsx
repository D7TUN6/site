import { generateHydrationScript, renderToString, renderToStringAsync } from 'solid-js/web'
import App from '@/App'
import type { Lang, LocaleDictionary } from '@/types/content'

// ── Server-only render entry (built by `vite build --ssr`) ────────────────
// Renders the exact DOM the client `render()` later produces, so the No-JS
// first paint already carries the full page height (kills the SPA mount CLS)
// and the LCP text arrives with the HTML, before any JS is downloaded.

type Preload = {
  dict: Partial<Record<Lang, LocaleDictionary>>
  config: Record<string, unknown>
}

function buildShims(pathname: string, preload: Preload) {
  const store = globalThis as unknown as Record<string, unknown>
  // Capture the REAL host timers *before* any global overwrite below, so the
  // wrappers below can never self-reference the shadowed globals (that turns
  // every global setTimeout call into infinite recursion).
  const nativeSetTimeout = setTimeout
  const nativeClearTimeout = clearTimeout
  const nativeSetInterval = setInterval
  const nativeClearInterval = clearInterval
  store.window = {
    location: { pathname },
    history: { pushState() {}, replaceState() {} },
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    matchMedia: () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    __PRERENDER_DICT__: preload.dict,
    __INITIAL_CONFIG__: preload.config,
    setTimeout: (fn: TimerHandler, ms?: number) => nativeSetTimeout(fn, ms),
    clearTimeout: nativeClearTimeout,
    setInterval: (fn: TimerHandler, ms?: number) => nativeSetInterval(fn, ms),
    clearInterval: nativeClearInterval,
    requestAnimationFrame: (cb: FrameRequestCallback) => nativeSetTimeout(cb, 0) as unknown as number,
    cancelAnimationFrame: nativeClearTimeout,
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    devicePixelRatio: 1,
    innerWidth: 412,
    innerHeight: 823,
    scrollX: 0,
    scrollY: 0,
    document: undefined as unknown as Document,
  }
  store.__PRERENDER_DICT__ = preload.dict
  store.__INITIAL_CONFIG__ = preload.config

  const noStorage = {
    getItem: () => null,
    setItem() {},
    removeItem() {},
    clear() {},
    key: () => null,
    get length() {
      return 0
    },
  }
  store.localStorage = noStorage
  store.sessionStorage = noStorage
  const noClassList = { add() {}, remove() {}, contains: () => false, toggle() {} }
  const noDataset = {}
  Object.defineProperty(store, 'navigator', {
    value: {
      userAgent: 'prerender',
      platform: '',
      language: 'en',
      languages: ['en'],
      hardwareConcurrency: 4,
      onLine: true,
      deviceMemory: 8,
      sendBeacon: () => false,
      mediaDevices: {
        getUserMedia: async () => {
          throw new Error('no media')
        },
      },
      clipboard: {},
    },
    configurable: true,
    writable: true,
  })
  store.document = {
    visibilityState: 'hidden',
    documentElement: {
      className: 'tier-3',
      classList: noClassList,
      dataset: {},
      style: {},
      setAttribute() {},
    },
    body: { classList: noClassList, style: {}, dataset: noDataset, appendChild() {}, setAttribute() {} },
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({
      getContext: () => null,
      setAttribute() {},
      classList: noClassList,
      style: {},
      appendChild() {},
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener() {},
    removeEventListener() {},
  }

  // Minimal HTMLAudioElement stand-in so module-level audio singletons
  // (PlayerEngine/AudioEngineManager) can be constructed during SSR.
  class AudioStub {
    preload = ''
    crossOrigin = null
    volume = 1
    muted = false
    paused = true
    src = ''
    currentTime = 0
    duration = NaN
    addEventListener() {}
    removeEventListener() {}
    load() {}
    play() {
      return Promise.resolve()
    }
    pause() {}
    setSrc() {}
    canPlayType() {
      return ''
    }
  }
  store.Audio = AudioStub

  // Bare-global browser APIs referenced directly (not via window.*). These
  // MUST delegate to the captured natives captured at the top of buildShims.
  store.cancelAnimationFrame = nativeClearTimeout
  store.requestAnimationFrame = (cb: FrameRequestCallback) => nativeSetTimeout(cb, 0) as unknown as number
  store.setTimeout = (fn: TimerHandler, ms?: number) => nativeSetTimeout(fn, ms)
  store.clearTimeout = nativeClearTimeout
  store.setInterval = (fn: TimerHandler, ms?: number) => nativeSetInterval(fn, ms)
  store.clearInterval = nativeClearInterval
}

export async function renderRoute(pathname: string, preload: Preload): Promise<string> {
  buildShims(pathname, preload)
  return renderToStringAsync(() => <App />)
}

export function renderRouteSync(pathname: string, preload: Preload): string {
  buildShims(pathname, preload)
  return renderToString(() => <App />)
}

export function renderTrivial(): string {
  buildShims('/', { dict: {}, config: {} })
  return renderToString(() => <div>trivial-ok</div>)
}

// Solid's async-hydration bridge preamble. Rendered pages carry an inline
// `$R` script that registers Suspense completions into `window._$HY`; without
// this head definition that script throws (`_$HY is not defined`) and
// Suspense boundaries hydrate by re-rendering instead of claiming the DOM.
export function getHydrationScript(): string {
  return generateHydrationScript()
}
