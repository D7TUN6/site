import { For, Show, type JSX } from 'solid-js'
import { renderSimpleMarkdown } from '@/lib/simpleMarkdown'
import type {
  ContentBlock,
  ContentChapter,
  ContentModule,
  ContentPage,
} from '../../shared/content-model'
import type { Lang } from '@/types/content'

export type PageNavigate = (href: string, event?: MouseEvent) => void

type DynamicRenderer = (module: ContentModule, chapter: ContentChapter) => JSX.Element

function safeHref(href: unknown): string | undefined {
  if (typeof href !== 'string') return undefined
  const value = href.trim()
  if (!value) return undefined
  if (value.startsWith('/') || value.startsWith('#')) return value
  if (/^https?:\/\//i.test(value)) return value
  return undefined
}

function LogoMark(props: { logo?: string }) {
  const logo = () => (props.logo || '').trim()
  return (
    <Show when={logo()}>
      <img
        class="page-block-logo"
        src={`/media/image/bio/logos/${logo().includes('.') ? logo() : `${logo()}.svg`}`}
        alt=""
        width="20"
        height="20"
        loading="lazy"
        onError={(e) => {
          e.currentTarget.style.display = 'none'
        }}
      />
    </Show>
  )
}

function ImageBlock(props: { block: ContentBlock }) {
  const src = () => (typeof props.block.src === 'string' ? props.block.src : '')
  const href = () => safeHref(props.block.href)
  const inner = (
    <>
      <img src={src()} alt={typeof props.block.alt === 'string' ? props.block.alt : ''} loading="lazy" decoding="async" />
      <Show when={typeof props.block.caption === 'string' && props.block.caption}>
        <figcaption>{String(props.block.caption)}</figcaption>
      </Show>
    </>
  )
  return (
    <Show when={src()}>
      <figure class="bio-figure page-content-figure">
        <Show when={href()} fallback={inner}>
          <a href={href()} target="_blank" rel="noopener noreferrer">
            {inner}
          </a>
        </Show>
      </figure>
    </Show>
  )
}

function LinkBlock(props: { block: ContentBlock }) {
  const href = () => safeHref(props.block.href)
  const body = (
    <>
      <LogoMark logo={typeof props.block.logo === 'string' ? props.block.logo : undefined} />
      <Show when={typeof props.block.img === 'string' && props.block.img}>
        <img
          class="bio-project-avatar"
          src={String(props.block.img)}
          alt=""
          width="26"
          height="26"
          loading="lazy"
        />
      </Show>
      <span class="page-block-link-label">{typeof props.block.label === 'string' ? props.block.label : String(props.block.href ?? '')}</span>
      <Show when={typeof props.block.desc === 'string' && props.block.desc}>
        <span class="page-block-link-desc"> — {String(props.block.desc)}</span>
      </Show>
    </>
  )
  return (
    <div class="page-block-link-row">
      <Show
        when={href()}
        fallback={<span>{body}</span>}
      >
        <a
          href={href()}
          target={href()!.startsWith('/') ? undefined : '_blank'}
          rel={href()!.startsWith('/') ? undefined : 'noopener noreferrer'}
        >
          {body}
        </a>
      </Show>
    </div>
  )
}

function BlockView(props: { block: ContentBlock }) {
  const b = () => props.block
  switch (b().type) {
    case 'heading': {
      const level = () => Math.min(4, Math.max(2, Number(b().level) || 2))
      return (
        <Show when={level() === 2} fallback={
          <Show when={level() === 3} fallback={<h4>{b().text ?? ''}</h4>}>
            <h3>{b().text ?? ''}</h3>
          </Show>
        }>
          <h2>{b().text ?? ''}</h2>
        </Show>
      )
    }
    case 'paragraph':
      return <p innerHTML={renderSimpleMarkdown(b().text ?? '')} />
    case 'quote':
      return <blockquote innerHTML={renderSimpleMarkdown(b().text ?? '')} />
    case 'html':
      return <div class="markdown-content" innerHTML={renderSimpleMarkdown(b().text ?? '')} />
    case 'image':
      return <ImageBlock block={b()} />
    case 'list': {
      const items = Array.isArray(b().items) ? (b().items as unknown[]) : []
      return (
        <ul class="page-content-list">
          <For each={items}>
            {(item) => (
              <li>{typeof item === 'string' ? item : JSON.stringify(item)}</li>
            )}
          </For>
        </ul>
      )
    }
    case 'link':
      return <LinkBlock block={b()} />
    case 'link-button': {
      const href = safeHref(b().href)
      return (
        <Show when={href}>
          <a
            class="shop-btn bio-chat-story page-block-button"
            href={href}
            target={href!.startsWith('/') ? undefined : '_blank'}
            rel={href!.startsWith('/') ? undefined : 'noopener noreferrer'}
          >
            {typeof b().label === 'string' && b().label ? String(b().label) : href}
          </a>
        </Show>
      )
    }
    case 'card': {
      const href = safeHref(b().href ?? b().url)
      const inner = (
        <>
          <Show when={typeof b().avatar === 'string' && b().avatar}>
            <img src={String(b().avatar)} alt="" width="64" height="64" loading="lazy" />
          </Show>
          <div>
            <strong>{String(typeof b().name === 'string' ? b().name : '')}</strong>
            <Show when={typeof b().role === 'string' && b().role}>
              <span class="page-block-role"> // {String(b().role)}</span>
            </Show>
            <Show when={typeof b().text === 'string' && b().text}>
              <p>{String(b().text)}</p>
            </Show>
          </div>
        </>
      )
      return (
        <Show when={href} fallback={<div class="page-content-card">{inner}</div>}>
          <a class="page-content-card" href={href} target="_blank" rel="noopener noreferrer">
            {inner}
          </a>
        </Show>
      )
    }
    case 'site': {
      const url = safeHref(b().url)
      return (
        <a
          class="page-content-card"
          href={url ?? '#'}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Show when={typeof b().badge === 'string' && b().badge}>
            <img src={String(b().badge)} alt="" width="88" height="31" loading="lazy" />
          </Show>
          <span>
            {String(typeof b().name === 'string' ? b().name : '')}
            {typeof b().owner === 'string' && b().owner ? ` // ${b().owner}` : ''}
          </span>
        </a>
      )
    }
    case 'graph-item':
    case 'json':
    default:
      return (
        <Show when={typeof b().text === 'string' && b().text}>
          <p innerHTML={renderSimpleMarkdown(String(b().text))} />
        </Show>
      )
  }
}

type GraphItem = { label: string; href?: string; logo?: string; warn?: string }
type GraphGroup = { title: string; items?: GraphItem[] }
type GraphItemBlock = { label: string; href?: string; logo?: string; warn?: string; group?: string }

function DepGraph(props: { groups: GraphGroup[]; title: string; standaloneItems?: GraphItemBlock[] }) {
  const groups = (): GraphGroup[] => {
    if (props.groups.length > 0) return props.groups
    const items = props.standaloneItems ?? []
    if (items.length === 0) return []
    if (items.some((item) => item.group !== undefined && item.group !== '')) {
      const map = new Map<string, GraphItem[]>()
      for (const item of items) {
        const group = item.group || 'links'
        const list = map.get(group) ?? []
        list.push({ label: item.label, href: item.href, logo: item.logo, warn: item.warn })
        map.set(group, list)
      }
      return [...map.entries()].map(([title, items]) => ({ title, items }))
    }
    return [{ title: props.title || 'list', items }]
  }
  return (
    <Show when={groups().length > 0}>
      <div class="page-content-graphs">
        <For each={groups()}>
          {(group) => (
            <div class="bio-section page-content-graph-group">
              <h3>{group.title}</h3>
              <ul class="page-content-graph-list">
                <For each={group.items ?? []}>
                  {(item) => (
                    <li>
                      <Show when={item.logo}>
                        <LogoMark logo={item.logo} />
                      </Show>
                      <Show when={item.href} fallback={<span>{item.label}</span>}>
                        <a href={item.href} target="_blank" rel="noopener noreferrer">
                          {item.label}
                        </a>
                      </Show>
                      <Show when={item.warn}>
                        <span class="bio-graph-warn"> {item.warn}</span>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          )}
        </For>
      </div>
    </Show>
  )
}

function ModuleView(props: {
  module: ContentModule
  chapter: ContentChapter
  renderDynamic?: DynamicRenderer
  lang: Lang
}) {
  const m = () => props.module
  const dynamic = () => props.renderDynamic?.(m(), props.chapter)
  switch (m().type) {
    case 'prose':
      return (
        <section class="bio-section page-content-module" aria-label={m().title || 'content'}>
          <For each={m().blocks}>{(block) => <BlockView block={block} />}</For>
        </section>
      )
    case 'html':
      return (
        <section class="bio-section markdown-content" innerHTML={renderSimpleMarkdown(String(m().config?.html ?? ''))} />
      )
    case 'gallery':
      return (
        <section class="bio-section page-content-module" aria-label={m().title || 'gallery'}>
          <Show when={m().title}><h2>{m().title}</h2></Show>
          <div class="bio-use-grid page-content-gallery">
            <For each={m().blocks}>{(block) => <BlockView block={block} />}</For>
          </div>
        </section>
      )
    case 'link-tree':
      return (
        <section class="bio-section page-content-module" aria-label={m().title || 'links'}>
          <For each={m().blocks}>{(block) => <BlockView block={block} />}</For>
        </section>
      )
    case 'dep-graph': {
      const cfg = m().config as { groups?: GraphGroup[] }
      const groups = Array.isArray(cfg?.groups) ? cfg.groups : []
      const standalone = m().blocks
        .filter((b) => b.type === 'graph-item' || b.type === 'link')
        .map((b) => ({
          label: typeof b.label === 'string' ? b.label : String(b.text ?? ''),
          href: typeof b.href === 'string' ? b.href : undefined,
          logo: typeof b.logo === 'string' ? b.logo : undefined,
          warn: typeof b.warn === 'string' ? b.warn : undefined,
          group: typeof b.group === 'string' ? b.group : undefined,
        }))
      if (groups.length === 0 && standalone.length === 0) return dynamic() ?? null
      return (
        <section class="bio-section page-content-module" aria-label={m().title || 'dependency graph'}>
          <Show when={m().title}><h2>[ {m().title} ]</h2></Show>
          <DepGraph groups={groups} title={m().title} standaloneItems={standalone} />
        </section>
      )
    }
    default: {
      const dyn = dynamic()
      if (dyn) return dyn
      return (
        <section class="bio-section page-content-module" aria-label={m().title || m().type}>
          <Show when={m().title}><h2>[ {m().title} ]</h2></Show>
          <For each={m().blocks}>{(block) => <BlockView block={block} />}</For>
        </section>
      )
    }
  }
}

export function PageContent(props: {
  page: ContentPage
  lang: Lang
  renderDynamic?: DynamicRenderer
  class?: string
}) {
  return (
    <div class={`page-content ${props.class ?? ''}`} data-content-page={props.page.key}>
      <For each={props.page.chapters}>
        {(chapter) => (
          <div class="page-content-chapter" data-chapter-id={chapter.id} data-chapter-title={chapter.title}>
            <For each={chapter.modules}>
              {(module) => (
                <div class="page-content-module-wrap" data-module-id={module.id} data-module-type={module.type}>
                  <ModuleView module={module} chapter={chapter} renderDynamic={props.renderDynamic} lang={props.lang} />
                </div>
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  )
}
