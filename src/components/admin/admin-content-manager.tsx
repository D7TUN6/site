import { For, Show, createSignal } from 'solid-js'
import type { Lang } from '@/types/content'
import { AdminContentPageEditor } from './admin-content-page-editor'
import { AdminArticleManager } from './admin-article-manager'

type ContentCategory = 'whois' | 'my-stuff' | 'media-space' | 'give-money'

type SubTab = {
  key: string
  label: string
  pageKey: string
  articleType?: 'news' | 'blog'
}

function subTabsFor(category: ContentCategory): SubTab[] {
  switch (category) {
    case 'whois':
      return [{ key: 'whois', label: 'whois', pageKey: 'whois' }]
    case 'my-stuff':
      return ['music', 'projects', 'radio', 'video', 'gallery'].map((key) => ({
        key,
        label: key,
        pageKey: `my-stuff.${key}`,
      }))
    case 'media-space':
      return [
        { key: 'news', label: 'site news', pageKey: 'media-space.news', articleType: 'news' },
        { key: 'blog', label: 'blog posts', pageKey: 'media-space.blog', articleType: 'blog' },
      ]
    case 'give-money':
      return [
        { key: 'merch', label: 'merch', pageKey: 'give-money.merch' },
        { key: 'donate', label: 'donate', pageKey: 'give-money.donate' },
      ]
  }
}

export function AdminContentManager(props: { lang: Lang; category: ContentCategory }) {
  const tabs = () => subTabsFor(props.category)
  const [active, setActive] = createSignal(tabs()[0]?.key ?? '')
  const current = () => tabs().find((tab) => tab.key === active()) ?? tabs()[0]

  // When the top-level admin tab changes, reset to that category's first sub-tab.
  return (
    <section class="admin-content-manager">
      <div class="admin-content-subtabs" role="tablist" aria-label={props.category}>
        <For each={tabs()}>
          {(tab) => (
            <button
              type="button"
              role="tab"
              aria-selected={current()?.key === tab.key}
              class={`shop-btn ${current()?.key === tab.key ? 'is-active' : 'shop-btn-secondary'}`}
              onClick={() => setActive(tab.key)}
            >
              {tab.label}
            </button>
          )}
        </For>
      </div>
      <Show when={current()}>
        {(tab) => (
          <>
            <Show when={tab().articleType}>
              {(type) => <AdminArticleManager lang={props.lang} type={type()} />}
            </Show>
            <AdminContentPageEditor
              lang={props.lang}
              pageKey={tab().pageKey}
              pageLabel={tab().pageKey}
            />
          </>
        )}
      </Show>
    </section>
  )
}
