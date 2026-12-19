import { Show } from 'solid-js'
import { ShopPage } from './shop'
import { getPageMarkdown } from '@/lib/pages'
import { renderSimpleMarkdown } from '@/lib/simpleMarkdown'
import type { UiCopy } from '@/lib/uiText'
import type { Lang } from '@/types/content'
import type { PublicConfig } from '@/lib/api/config'

export function GiveMoneyPage(props: {
  lang: Lang
  copy: UiCopy
  navigate: (href: string, event?: MouseEvent) => void
  incrementCart: (slug: string, delta?: number) => void
  cartTotalItems: () => number
  publicConfig?: PublicConfig | null
}) {
  return (
    <div class="give-money-page">
      <h1>give money to dtun</h1>
      <Show when={props.publicConfig?.features?.shop !== false}>
        <section aria-label="shop">
          <ShopPage
            lang={props.lang}
            copy={props.copy}
            navigate={props.navigate}
            incrementCart={props.incrementCart}
            cartTotalItems={props.cartTotalItems}
          />
        </section>
      </Show>
      <section class="give-money-donate" aria-label="donate">
        <h2>donate</h2>
        <article
          class="markdown-content"
          innerHTML={renderSimpleMarkdown(getPageMarkdown(props.lang, 'donate'))}
        />
      </section>
    </div>
  )
}
