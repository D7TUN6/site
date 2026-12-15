import { hydrate, render } from 'solid-js/web'
import './styles/critical.css'
import './styles/deferred.css'
// Authoritative recovered design layer; must stay last so it wins the cascade.
import './styles/design-latest.css'
import App from './App.tsx'
import { detectDeviceTier } from './lib/perf/tier-detector.ts'
import { initCursorMode } from './lib/cursorMode.ts'

// Apply the cached device tier synchronously (benchmarked on first visit and
// cached in localStorage) so the tier-X classes gate the heavy CSS effects
// before the first paint.
detectDeviceTier()

const root = document.getElementById('root')!

// Pages served from the prerender cache ship the full SSR DOM inside #root;
// claim it with `hydrate` instead of mounting a second copy on top (Solid's
// `render` appends rather than replaces, so a stale `render` stacked a full
// duplicate of the site under the static one). Routes without prerendered
// HTML (SPA-fallback: blog feeds, detail pages, admin, shop cart…) have an
// empty root and must be client-rendered from scratch.
if (root.children.length > 0) {
  hydrate(() => <App />, root)
} else {
  render(() => <App />, root)
}

// Glyph-precise custom text cursor (must run after the app is mounted so
// elementFromPoint sees real content).
initCursorMode()
