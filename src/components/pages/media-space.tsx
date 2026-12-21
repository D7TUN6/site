import { Show, createEffect, createSignal } from 'solid-js'
import { NewsIndex } from './news'
import { BlogIndex } from './blog'
import { readTab, writeTab } from '@/lib/tabMemory'
import type { Lang } from '@/types/content'

export function MediaSpacePage(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
  navNews: string
  navBlog: string
  initialTab?: 'news' | 'blog'
}) {
  const [tab, setTab] = createSignal<'news' | 'blog'>(props.initialTab ?? readTab('media-space', 'news'))
  createEffect(() => {
    if (props.initialTab) pick(props.initialTab)
  })
  const pick = (next: 'news' | 'blog') => {
    setTab(next)
    writeTab('media-space', next)
    const href = `/${props.lang}/media-space/${next}`
    if (window.location.pathname !== href) window.history.replaceState({}, '', href)
  }
  return (
    <div class="media-space-page">
      <h1>media space</h1>
      <div class="media-space-switch" role="tablist" aria-label="media space">
        <button
          type="button"
          role="tab"
          aria-selected={tab() === 'news'}
          class={`shop-btn${tab() === 'news' ? ' is-active' : ''}`}
          onClick={() => pick('news')}
        >
          site news
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab() === 'blog'}
          class={`shop-btn${tab() === 'blog' ? ' is-active' : ''}`}
          onClick={() => pick('blog')}
        >
          blog posts
        </button>
      </div>
      <Show when={tab() === 'news'} fallback={<BlogIndex lang={props.lang} navigate={props.navigate} navBlog={props.navBlog} />}>
        <NewsIndex lang={props.lang} navigate={props.navigate} navNews={props.navNews} />
      </Show>
    </div>
  )
}
