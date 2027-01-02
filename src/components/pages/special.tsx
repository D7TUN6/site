import { For, Match, Show, Switch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  fetchSpecial,
  subscribeSpecial,
  type LocalizedSpecial,
  type LocalizedThanksCard,
  type WebringSite,
} from '@/lib/special'

function copyFor(_lang: Lang) {
  return {
        profileRole: 'fullstack programmer, underground musician',
        thanksTitle: 'special thanks',
        thanksEmpty: 'the list is empty for now',
        bannerTitle: 'site 88x31 banner',
        bannerHint: 'embed this code on your site:',
        copy: 'copy',
        copied: 'copied!',
        webringTitle: 'local webring',
        otoringTitle: 'otoring',
        webringEmpty: 'the webring is empty for now',
        webringHint: 'confirmed mutual sites only',
        prev: 'prev',
        random: 'random',
        next: 'next',
        loading: 'loading...',
        error: 'failed to load content',
      }
}

const PROFILE_URL = 'https://t.me/d7tun6'

export type SpecialSectionKind = 'thanks' | 'banner' | 'webring' | 'otoring'
export type SpecialSectionSpec = {
  kind: SpecialSectionKind
  title?: string
  config?: Record<string, unknown>
}

const DEFAULT_SECTIONS: SpecialSectionSpec[] = [
  { kind: 'thanks' },
  { kind: 'banner' },
  { kind: 'webring' },
  { kind: 'otoring' },
]

function ThanksCardInner(props: { card: LocalizedThanksCard }) {
  return (
    <>
      <div class="special-thanks-avatar">
        <Show
          when={props.card.avatar}
          fallback={<span class="special-avatar-fallback">{props.card.name.slice(0, 1).toUpperCase()}</span>}
        >
          <img src={props.card.avatar} alt={props.card.name} width="72" height="72" loading="lazy" />
        </Show>
      </div>
      <div class="special-thanks-body">
        <div class="special-thanks-head">
          <span class="special-thanks-name">{props.card.name}</span>
          <Show when={props.card.role}>
            <span class="special-thanks-role">{props.card.role}</span>
          </Show>
        </div>
        <p class="special-thanks-text">{props.card.text}</p>
      </div>
    </>
  )
}

function ThanksCardEntry(props: { card: LocalizedThanksCard }) {
  return (
    <Show
      when={props.card.url}
      fallback={
        <div class="special-thanks-card">
          <ThanksCardInner card={props.card} />
        </div>
      }
    >
      <a
        class="special-thanks-card special-thanks-link"
        href={props.card.url}
        target="_blank"
        rel="noopener noreferrer"
        title={props.card.url}
      >
        <ThanksCardInner card={props.card} />
      </a>
    </Show>
  )
}

export function SpecialSections(props: {
  lang: Lang
  showProfile?: boolean
  sections?: SpecialSectionSpec[]
}) {
  const c = () => copyFor(props.lang)
  const sections = () => (props.sections && props.sections.length > 0 ? props.sections : DEFAULT_SECTIONS)
  const text = (spec: SpecialSectionSpec, key: string, fallback: string) => {
    const value = spec.config?.[key]
    return typeof value === 'string' && value.length > 0 ? value : fallback
  }
  const [special, setSpecial] = createSignal<LocalizedSpecial | null>(null)
  const [failed, setFailed] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  const [ringIndex, setRingIndex] = createSignal(0)

  createEffect(() => {
    const lang = props.lang
    let cancelled = false
    setSpecial(null)
    setFailed(false)
    fetchSpecial(lang)
      .then((data) => {
        if (!cancelled) {
          setSpecial(data)
          setFailed(false)
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    const unsubscribe = subscribeSpecial(lang, (data) => {
      setSpecial(data)
      setFailed(false)
    })
    onCleanup(() => {
      cancelled = true
      unsubscribe()
    })
  })

  const webring = () => special()?.webring ?? []
  const ringAt = (index: number) => {
    const list = webring()
    if (list.length === 0) return null
    return list[((index % list.length) + list.length) % list.length]
  }
  const step = (delta: number) => setRingIndex((index) => index + delta)
  const openSite = (site: WebringSite | null) => {
    if (site) window.open(site.url, '_blank', 'noopener,noreferrer')
  }
  const randomSite = () => {
    const list = webring()
    if (list.length === 0) return
    openSite(list[Math.floor(Math.random() * list.length)])
  }
  const currentSite = createMemo(() => ringAt(ringIndex()))

  // Preview always uses the locally served badge; the embed code below
  // carries the absolute canonical URL for external hotlinking.
  const bannerPreviewSrc = '/media/image/badges/d7tun6-88x31.gif?v=2'

  const copyBanner = async () => {
    const code = special()?.bannerHtml ?? ''
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // clipboard unavailable (insecure context) - ignore
    }
  }

  return (
    <Show when={special()} fallback={<p class="special-status">{failed() ? c().error : c().loading}</p>}>
      <Show when={props.showProfile !== false}>
        <a
          class="special-section special-profile special-profile-link"
          href={PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="d7tun6"
        >
          <div class="special-profile-avatar">
            <img src="/media/image/people/d7tun6.webp?v=2" alt="d7tun6" width="160" height="160" loading="lazy" />
          </div>
          <div class="special-profile-body">
            <h2 class="special-nick">d7tun6</h2>
            <p class="special-role">{c().profileRole}</p>
            <p class="special-bio">{special()!.bio}</p>
          </div>
        </a>
      </Show>

      <For each={sections()}>
        {(spec) => (
          <Switch>
            <Match when={spec.kind === 'thanks'}>
              <section
                class="special-section"
                aria-label={spec.title || c().thanksTitle}
              >
                <h2 class="special-title">[ {spec.title || c().thanksTitle} ]</h2>
                <Show
                  when={special()!.thanks.length > 0}
                  fallback={
                    <p class="special-status">{text(spec, 'empty', c().thanksEmpty)}</p>
                  }
                >
                  <div class="special-thanks">
                    <For each={special()!.thanks}>{(card) => <ThanksCardEntry card={card} />}</For>
                  </div>
                </Show>
              </section>
            </Match>
            <Match when={spec.kind === 'banner'}>
              <section class="special-section" aria-label={spec.title || c().bannerTitle}>
                <h2 class="special-title">[ {spec.title || c().bannerTitle} ]</h2>
                <div class="special-banner">
                  <img
                    class="special-banner-preview"
                    src={bannerPreviewSrc}
                    alt={text(spec, 'previewAlt', 'd7tun6 88x31')}
                    width="88"
                    height="31"
                  />
                  <div class="special-embed">
                    <p class="special-embed-hint">{text(spec, 'hint', c().bannerHint)}</p>
                    <pre class="special-embed-code">{special()!.bannerHtml}</pre>
                    <button type="button" class="shop-btn shop-btn-secondary special-copy" onClick={copyBanner}>
                      {copied() ? text(spec, 'copied', c().copied) : text(spec, 'copy', c().copy)}
                    </button>
                  </div>
                </div>
              </section>
            </Match>
            <Match when={spec.kind === 'webring'}>
              <section class="special-section" aria-label={spec.title || c().webringTitle}>
                <h2 class="special-title">[ {spec.title || c().webringTitle} ]</h2>
                <Show
                  when={webring().length > 0}
                  fallback={
                    <p class="special-status">{text(spec, 'empty', c().webringEmpty)}</p>
                  }
                >
                  <div class="special-webring-nav">
                    <button type="button" class="shop-btn shop-btn-secondary" onClick={() => step(-1)}>
                      ← {text(spec, 'prev', c().prev)}
                    </button>
                    <button type="button" class="shop-btn special-webring-current" onClick={randomSite}>
                      {currentSite()?.name ?? text(spec, 'random', c().random)}
                    </button>
                    <button type="button" class="shop-btn shop-btn-secondary" onClick={() => step(1)}>
                      {text(spec, 'next', c().next)} →
                    </button>
                  </div>
                  <div class="special-webring-list">
                    <For each={webring()}>
                      {(site, index) => (
                        <button
                          type="button"
                          class={`special-webring-item${index() === ringIndex() ? ' is-active' : ''}`}
                          onClick={() => {
                            setRingIndex(index())
                            openSite(site)
                          }}
                          title={site.owner ? `${site.name} // ${site.owner}` : site.name}
                        >
                          <Show when={site.badge}>
                            <img src={site.badge} alt={site.name} width="88" height="31" loading="lazy" />
                          </Show>
                          <span class="special-webring-name">{site.name}</span>
                        </button>
                      )}
                    </For>
                  </div>
                </Show>
              </section>
            </Match>
            <Match when={spec.kind === 'otoring'}>
              <section class="special-section" aria-label={spec.title || c().otoringTitle}>
                <h2 class="special-title">[ {spec.title || c().otoringTitle} ]</h2>
                <div class="special-webring-nav">
                  <a
                    class="shop-btn shop-btn-secondary"
                    href="https://otomir23.me/webring/d7tun6-site/prev"
                  >
                    ← {text(spec, 'prev', c().prev)}
                  </a>
                  <a class="shop-btn special-webring-current" href="https://webring.otomir23.me/">
                    {text(spec, 'home', c().otoringTitle)}
                  </a>
                  <a
                    class="shop-btn shop-btn-secondary"
                    href="https://otomir23.me/webring/d7tun6-site/next"
                  >
                    {text(spec, 'next', c().next)} →
                  </a>
                </div>
              </section>
            </Match>
          </Switch>
        )}
      </For>
    </Show>
  )
}
