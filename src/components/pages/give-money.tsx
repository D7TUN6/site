import { Show, createEffect } from 'solid-js'
import { ShopPage } from './shop'
import { PageContent } from '../page-content'
import { usePageContent } from '@/lib/content-pages'
import type { ContentModule } from '../../../shared/content-model'
import type { UiCopy } from '@/lib/uiText'
import { writeTab } from '@/lib/tabMemory'
import type { Lang } from '@/types/content'
import type { PublicConfig } from '@/lib/api/config'

type MoneyTab = 'merch' | 'nothing'

export function GiveMoneyPage(props: {
  lang: Lang
  copy: UiCopy
  navigate: (href: string, event?: MouseEvent) => void
  incrementCart: (slug: string, delta?: number) => void
  cartTotalItems: () => number
  publicConfig?: PublicConfig | null
  initialTab?: MoneyTab
}) {
  const shopEnabled = () => props.publicConfig?.features?.shop !== false
  const tab = () => (props.initialTab === 'nothing' || !shopEnabled() ? 'nothing' : 'merch')
  const page = usePageContent(() => (tab() === 'nothing' ? 'give-money.donate' : 'give-money.merch'))
  const choose = (next: MoneyTab) => {
    writeTab('give-money', next)
    props.navigate(next === 'merch' ? '/give-money/merch' : '/give-money/donate')
  }
  createEffect(() => {
    if (!shopEnabled() && props.initialTab === 'merch') props.navigate('/give-money/donate')
  })
  return (
    <div class="give-money-page">
      <h1>give money to dtun</h1>
      <div class="media-space-switch" role="tablist" aria-label="give money to dtun">
        <Show when={shopEnabled()}>
          <button
            type="button"
            role="tab"
            aria-selected={tab() === 'merch'}
            class={`shop-btn${tab() === 'merch' ? ' is-active' : ''}`}
            onClick={() => choose('merch')}
          >
            give for merch
          </button>
        </Show>
        <button
          type="button"
          role="tab"
          aria-selected={tab() === 'nothing'}
          class={`shop-btn${tab() === 'nothing' ? ' is-active' : ''}`}
          onClick={() => choose('nothing')}
        >
          give for nothing
        </button>
      </div>
      <PageContent
        page={page()}
        lang={props.lang}
        renderDynamic={(module: ContentModule) => {
          if (module.type === 'shop' && tab() === 'merch' && shopEnabled()) {
            return (
              <section aria-label="shop">
                <ShopPage
                  lang={props.lang}
                  copy={props.copy}
                  navigate={props.navigate}
                  incrementCart={props.incrementCart}
                  cartTotalItems={props.cartTotalItems}
                />
              </section>
            )
          }
          return null
        }}
      />
    </div>
  )
}
