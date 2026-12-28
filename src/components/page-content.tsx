import { For, Match, Show, Switch, type JSX } from 'solid-js'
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
        <span class="page-block-link-desc"> - {String(props.block.desc)}</span>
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

function CardBody(props: { block: ContentBlock }) {
  return (
    <>
      <Show when={typeof props.block.avatar === 'string' && props.block.avatar}>
        <img src={String(props.block.avatar)} alt="" width="64" height="64" loading="lazy" />
      </Show>
      <div>
        <strong>{String(typeof props.block.name === 'string' ? props.block.name : '')}</strong>
        <Show when={typeof props.block.role === 'string' && props.block.role}>
          <span class="page-block-role"> // {String(props.block.role)}</span>
        </Show>
        <Show when={typeof props.block.text === 'string' && props.block.text}>
          <p>{String(props.block.text)}</p>
        </Show>
      </div>
    </>
  )
}

function BlockView(props: { block: ContentBlock }) {
  const headingLevel = () => Math.min(4, Math.max(2, Number(props.block.level) || 2))
  return (
    <Switch>
      <Match when={props.block.type === 'heading'}>
        <Show
          when={headingLevel() === 2}
          fallback={
            <Show when={headingLevel() === 3} fallback={<h4>{props.block.text ?? ''}</h4>}>
              <h3>{props.block.text ?? ''}</h3>
            </Show>
          }
        >
          <h2>{props.block.text ?? ''}</h2>
        </Show>
      </Match>
      <Match when={props.block.type === 'paragraph'}>
        <p innerHTML={renderSimpleMarkdown(props.block.text ?? '')} />
      </Match>
      <Match when={props.block.type === 'quote'}>
        <blockquote innerHTML={renderSimpleMarkdown(props.block.text ?? '')} />
      </Match>
      <Match when={props.block.type === 'html'}>
        <div class="markdown-content" innerHTML={renderSimpleMarkdown(props.block.text ?? '')} />
      </Match>
      <Match when={props.block.type === 'image'}>
        <ImageBlock block={props.block} />
      </Match>
      <Match when={props.block.type === 'list'}>
        <ul class="page-content-list">
          <For each={Array.isArray(props.block.items) ? (props.block.items as unknown[]) : []}>
            {(item) => (
              <li>{typeof item === 'string' ? item : JSON.stringify(item)}</li>
            )}
          </For>
        </ul>
      </Match>
      <Match when={props.block.type === 'link'}>
        <LinkBlock block={props.block} />
      </Match>
      <Match when={props.block.type === 'link-button'}>
        <Show when={safeHref(props.block.href)}>
          <a
            class="shop-btn bio-chat-story page-block-button"
            href={safeHref(props.block.href)}
            target={safeHref(props.block.href)?.startsWith('/') ? undefined : '_blank'}
            rel={safeHref(props.block.href)?.startsWith('/') ? undefined : 'noopener noreferrer'}
          >
            {typeof props.block.label === 'string' && props.block.label
              ? String(props.block.label)
              : safeHref(props.block.href)}
          </a>
        </Show>
      </Match>
      <Match when={props.block.type === 'card'}>
        <Show
          when={safeHref(props.block.href ?? props.block.url)}
          fallback={
            <div class="page-content-card">
              <CardBody block={props.block} />
            </div>
          }
        >
          <a
            class="page-content-card"
            href={safeHref(props.block.href ?? props.block.url)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <CardBody block={props.block} />
          </a>
        </Show>
      </Match>
      <Match when={props.block.type === 'site'}>
        <a
          class="page-content-card"
          href={safeHref(props.block.url) ?? '#'}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Show when={typeof props.block.badge === 'string' && props.block.badge}>
            <img src={String(props.block.badge)} alt="" width="88" height="31" loading="lazy" />
          </Show>
          <span>
            {String(typeof props.block.name === 'string' ? props.block.name : '')}
            {typeof props.block.owner === 'string' && props.block.owner ? ` // ${props.block.owner}` : ''}
          </span>
        </a>
      </Match>
      <Match when={true}>
        <Show when={typeof props.block.text === 'string' && props.block.text}>
          <p innerHTML={renderSimpleMarkdown(String(props.block.text))} />
        </Show>
      </Match>
    </Switch>
  )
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
  const dynamic = () => props.renderDynamic?.(props.module, props.chapter)
  const depGroups = (): GraphGroup[] => {
    const cfg = props.module.config as { groups?: GraphGroup[] }
    return Array.isArray(cfg?.groups) ? cfg.groups : []
  }
  const depStandalone = (): GraphItemBlock[] =>
    props.module.blocks
      .filter((block) => block.type === 'graph-item' || block.type === 'link')
      .map((block) => ({
        label: typeof block.label === 'string' ? block.label : String(block.text ?? ''),
        href: typeof block.href === 'string' ? block.href : undefined,
        logo: typeof block.logo === 'string' ? block.logo : undefined,
        warn: typeof block.warn === 'string' ? block.warn : undefined,
        group: typeof block.group === 'string' ? block.group : undefined,
      }))
  return (
    <Switch>
      <Match when={props.module.type === 'prose'}>
        <section class="bio-section page-content-module" aria-label={props.module.title || 'content'}>
          <For each={props.module.blocks}>{(block) => <BlockView block={block} />}</For>
        </section>
      </Match>
      <Match when={props.module.type === 'html'}>
        <section
          class="bio-section markdown-content"
          innerHTML={renderSimpleMarkdown(String(props.module.config?.html ?? ''))}
        />
      </Match>
      <Match when={props.module.type === 'gallery'}>
        <section class="bio-section page-content-module" aria-label={props.module.title || 'gallery'}>
          <Show when={props.module.title}><h2>{props.module.title}</h2></Show>
          <div class="bio-use-grid page-content-gallery">
            <For each={props.module.blocks}>{(block) => <BlockView block={block} />}</For>
          </div>
        </section>
      </Match>
      <Match when={props.module.type === 'link-tree'}>
        <section class="bio-section page-content-module" aria-label={props.module.title || 'links'}>
          <For each={props.module.blocks}>{(block) => <BlockView block={block} />}</For>
        </section>
      </Match>
      <Match when={props.module.type === 'dep-graph'}>
        <Show
          when={depGroups().length > 0 || depStandalone().length > 0}
          fallback={dynamic() ?? null}
        >
          <section class="bio-section page-content-module" aria-label={props.module.title || 'dependency graph'}>
            <Show when={props.module.title}><h2>[ {props.module.title} ]</h2></Show>
            <DepGraph
              groups={depGroups()}
              title={props.module.title}
              standaloneItems={depStandalone()}
            />
          </section>
        </Show>
      </Match>
      <Match when={true}>
        <Show
          when={dynamic()}
          fallback={
            <section class="bio-section page-content-module" aria-label={props.module.title || props.module.type}>
              <Show when={props.module.title}><h2>[ {props.module.title} ]</h2></Show>
              <For each={props.module.blocks}>{(block) => <BlockView block={block} />}</For>
            </section>
          }
        >
          {dynamic()}
        </Show>
      </Match>
    </Switch>
  )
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
