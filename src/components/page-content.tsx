import { createMemo, For, Match, Show, Switch, type JSX } from 'solid-js'
import { renderSimpleMarkdown } from '@/lib/simpleMarkdown'
import {
  BioFigure,
  DepGraph,
  GenreMap,
  LOGO,
  LogoTree as RichLogoTree,
  type GenreNode,
  type GraphGroup,
  type GraphItem,
} from '@/components/whois-rich'
import {
  SpecialSections,
  type SpecialSectionKind,
  type SpecialSectionSpec,
} from '@/components/pages/special'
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

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function ImageBlock(props: { block: ContentBlock }) {
  const src = () => textOf(props.block.src)
  const alt = () => textOf(props.block.alt)
  const caption = () => textOf(props.block.caption)
  const href = () => safeHref(props.block.href)
  const figure = (
    <BioFigure
      src={src()}
      alt={alt()}
      caption={caption() || undefined}
      wide={Boolean(props.block.wide)}
      tall={Boolean(props.block.tall)}
      interactive={!href()}
    />
  )
  return (
    <Show when={src()}>
      <Show
        when={href()}
        fallback={figure}
      >
        <a
          class="bio-exethyl-link"
          href={href()}
          target={href()!.startsWith('/') ? undefined : '_blank'}
          rel={href()!.startsWith('/') ? undefined : 'noopener noreferrer'}
        >
          {figure}
        </a>
      </Show>
    </Show>
  )
}

function LinkBlockBody(props: { block: ContentBlock }) {
  const logo = () => textOf(props.block.logo).trim()
  const img = () => textOf(props.block.img)
  return (
    <>
      <Show when={logo()}>
        <img class="page-block-logo" src={LOGO(logo())} alt="" width="20" height="20" loading="lazy" />
      </Show>
      <Show when={img()}>
        <img class="bio-project-avatar" src={img()} alt="" width="26" height="26" loading="lazy" />
      </Show>
      <span class="page-block-link-label">{textOf(props.block.label) || textOf(props.block.href)}</span>
      <Show when={textOf(props.block.desc)}>
        <span class="page-block-link-desc"> - {textOf(props.block.desc)}</span>
      </Show>
    </>
  )
}

function LinkBlock(props: { block: ContentBlock }) {
  const href = () => safeHref(props.block.href)
  return (
    <div class="page-block-link-row">
      <Show when={href()} fallback={<span><LinkBlockBody block={props.block} /></span>}>
        <a
          href={href()}
          target={href()!.startsWith('/') ? undefined : '_blank'}
          rel={href()!.startsWith('/') ? undefined : 'noopener noreferrer'}
        >
          <LinkBlockBody block={props.block} />
        </a>
      </Show>
    </div>
  )
}

function CardBody(props: { block: ContentBlock }) {
  return (
    <>
      <Show when={textOf(props.block.avatar)}>
        <img src={textOf(props.block.avatar)} alt="" width="64" height="64" loading="lazy" />
      </Show>
      <div>
        <strong>{textOf(props.block.name)}</strong>
        <Show when={textOf(props.block.role)}>
          <span class="page-block-role"> // {textOf(props.block.role)}</span>
        </Show>
        <Show when={textOf(props.block.text)}>
          <p>{textOf(props.block.text)}</p>
        </Show>
      </div>
    </>
  )
}

function BlockView(props: { block: ContentBlock; listClass?: string }) {
  const headingLevel = () => Math.min(4, Math.max(2, Number(props.block.level) || 2))
  return (
    <Switch>
      <Match when={props.block.type === 'heading'}>
        <Show
          when={headingLevel() === 2}
          fallback={
            <Show when={headingLevel() === 3} fallback={<h4>{textOf(props.block.text)}</h4>}>
              <h3>{textOf(props.block.text)}</h3>
            </Show>
          }
        >
          <h2>{textOf(props.block.text)}</h2>
        </Show>
      </Match>
      <Match when={props.block.type === 'paragraph'}>
        <div class="page-block-paragraph" innerHTML={renderSimpleMarkdown(textOf(props.block.text))} />
      </Match>
      <Match when={props.block.type === 'quote'}>
        <blockquote innerHTML={renderSimpleMarkdown(textOf(props.block.text))} />
      </Match>
      <Match when={props.block.type === 'html'}>
        <div class="markdown-content" innerHTML={renderSimpleMarkdown(textOf(props.block.text))} />
      </Match>
      <Match when={props.block.type === 'image'}>
        <ImageBlock block={props.block} />
      </Match>
      <Match when={props.block.type === 'list'}>
        <ul class={props.listClass || textOf(props.block.className) || undefined}>
          <For each={Array.isArray(props.block.items) ? (props.block.items as unknown[]) : []}>
            {(item) => <li>{typeof item === 'string' ? item : JSON.stringify(item)}</li>}
          </For>
        </ul>
      </Match>
      <Match when={props.block.type === 'link'}>
        <LinkBlock block={props.block} />
      </Match>
      <Match when={props.block.type === 'link-button'}>
        <Show when={safeHref(props.block.href)}>
          <a
            class={`shop-btn${textOf(props.block.className) ? ` ${textOf(props.block.className)}` : ''}`}
            href={safeHref(props.block.href)}
            target={safeHref(props.block.href)?.startsWith('/') ? undefined : '_blank'}
            rel={safeHref(props.block.href)?.startsWith('/') ? undefined : 'noopener noreferrer'}
          >
            {textOf(props.block.label) || safeHref(props.block.href)}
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
          <Show when={textOf(props.block.badge)}>
            <img src={textOf(props.block.badge)} alt="" width="88" height="31" loading="lazy" />
          </Show>
          <span>
            {textOf(props.block.name)}
            {textOf(props.block.owner) ? ` // ${textOf(props.block.owner)}` : ''}
          </span>
        </a>
      </Match>
      <Match when={true}>
        <Show when={textOf(props.block.text)}>
          <p innerHTML={renderSimpleMarkdown(textOf(props.block.text))} />
        </Show>
      </Match>
    </Switch>
  )
}

function ProseBody(props: { blocks: ContentBlock[]; groupImages?: boolean; listClass?: string }) {
  const rows = () => {
    if (!props.groupImages) {
      return props.blocks.map((block) => ({ image: false, blocks: [block] }))
    }
    const out: Array<{ image: boolean; blocks: ContentBlock[] }> = []
    for (const block of props.blocks) {
      const previous = out[out.length - 1]
      if (block.type === 'image') {
        if (previous?.image) previous.blocks.push(block)
        else out.push({ image: true, blocks: [block] })
      } else {
        out.push({ image: false, blocks: [block] })
      }
    }
    return out
  }
  return (
    <For each={rows()}>
      {(row) => (
        <Show
          when={row.image}
          fallback={
            <For each={row.blocks}>
              {(block) => <BlockView block={block} listClass={props.listClass} />}
            </For>
          }
        >
          <div class="bio-photo-row">
            <For each={row.blocks}>
              {(block) => <BlockView block={block} listClass={props.listClass} />}
            </For>
          </div>
        </Show>
      )}
    </For>
  )
}

type BlockGroup = { kind: 'blocks'; blocks: ContentBlock[] } | { kind: 'links'; blocks: ContentBlock[] }

function groupBlocks(blocks: ContentBlock[]): BlockGroup[] {
  const groups: BlockGroup[] = []
  for (const block of blocks) {
    if (block.type === 'link') {
      const previous = groups[groups.length - 1]
      if (previous?.kind === 'links') previous.blocks.push(block)
      else groups.push({ kind: 'links', blocks: [block] })
      continue
    }
    groups.push({ kind: 'blocks', blocks: [block] })
  }
  return groups
}

function linkItems(blocks: ContentBlock[]): GraphItem[] {
  return blocks.map((block) => ({
    label: textOf(block.label) || textOf(block.href),
    href: textOf(block.href),
    logo: textOf(block.logo) || undefined,
    warn: textOf(block.warn) || undefined,
  }))
}

function ProjectsList(props: { blocks: ContentBlock[] }) {
  return (
    <ul class="bio-projects">
      <For each={props.blocks}>
        {(block) => {
          const label = () => textOf(block.label) || textOf(block.href)
          const href = () => safeHref(block.href) ?? `https://github.com/D7TUN6/${label()}`
          const target = () => (href().startsWith('/') ? undefined : '_blank')
          return (
            <li>
              <Show when={textOf(block.img)}>
                <img class="bio-project-avatar" src={textOf(block.img)} alt="" width="26" height="26" loading="lazy" />
              </Show>
              <a href={href()} target={target()} rel={target() ? 'noopener noreferrer' : undefined}>
                {label()}
              </a>
              <Show when={textOf(block.desc)}>
                <span> - {textOf(block.desc)}</span>
              </Show>
            </li>
          )
        }}
      </For>
    </ul>
  )
}

function LinkTreeModule(props: { module: ContentModule }) {
  const variant = () => textOf(props.module.config?.variant)
  const blocks = () => props.module.blocks
  return (
    <section class="bio-section" aria-label={props.module.title || 'links'}>
      <Show when={props.module.title}>
        <h2>[ {props.module.title} ]</h2>
      </Show>
      <Show
        when={variant() === 'logo-tree'}
        fallback={
          <Show
            when={variant() === 'projects'}
            fallback={<ProseBody blocks={blocks()} />}
          >
            <For each={groupBlocks(blocks())}>
              {(group) => (
                <Show
                  when={group.kind === 'links'}
                  fallback={
                    <For each={group.blocks}>
                      {(block) => <BlockView block={block} />}
                    </For>
                  }
                >
                  <ProjectsList blocks={group.blocks} />
                </Show>
              )}
            </For>
          </Show>
        }
      >
        <For each={groupBlocks(blocks())}>
          {(group) => (
            <Show
              when={group.kind === 'links'}
              fallback={
                <For each={group.blocks}>
                  {(block) => <BlockView block={block} />}
                </For>
              }
            >
              <RichLogoTree items={linkItems(group.blocks)} />
            </Show>
          )}
        </For>
      </Show>
    </section>
  )
}

function DepGraphModule(props: { module: ContentModule }) {
  const groups = (): GraphGroup[] => {
    const cfg = props.module.config as { groups?: GraphGroup[] }
    return Array.isArray(cfg?.groups) ? cfg.groups : []
  }
  return (
    <section class="bio-section" aria-label={props.module.title || 'dependency graph'}>
      <Show when={props.module.title}>
        <h2>[ {props.module.title} ]</h2>
      </Show>
      <For each={props.module.blocks.filter((block) => block.type !== 'graph-item')}>
        {(block) => <BlockView block={block} />}
      </For>
      <Show when={groups().length > 0}>
        <DepGraph groups={groups()} title={props.module.title || 'dependency graph'} />
      </Show>
    </section>
  )
}

function GenreMapModule(props: { module: ContentModule }) {
  const cfg = () => props.module.config
  const images = () => props.module.blocks.filter((block) => block.type === 'image')
  const links = () => props.module.blocks.filter((block) => block.type === 'link')
  const tree = (): GenreNode[] => (Array.isArray(cfg().tree) ? (cfg().tree as GenreNode[]) : [])
  const decaying = (): GenreNode[] => (Array.isArray(cfg().decaying) ? (cfg().decaying as GenreNode[]) : [])
  const tags = (): string[] => {
    const value = cfg().tags
    return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === 'string') : []
  }
  const genresTitle = () => textOf(cfg().genresTitle) || 'genres'
  const note = () => textOf(cfg().note)
  const legend = () => textOf(cfg().legend)
  const tagsLabel = () => textOf(cfg().tagsLabel) || 'tags / styles'
  return (
    <section class="bio-section" aria-label={props.module.title || 'genres'}>
      <Show when={props.module.title}>
        <h2>[ {props.module.title} ]</h2>
      </Show>
      <div class="bio-music-block">
        <For each={images()}>{(block) => <BlockView block={block} />}</For>
        <div class="bio-platforms">
          <For each={links()}>
            {(block) => {
              const label = () => textOf(block.label) || textOf(block.href)
              const href = () => safeHref(block.href)
              return (
                <Show when={href()}>
                  <a
                    class="bio-platform"
                    href={href()}
                    target={href()!.startsWith('/') ? undefined : '_blank'}
                    rel={href()!.startsWith('/') ? undefined : 'noopener noreferrer'}
                    aria-label={label()}
                    title={label()}
                  >
                    <Show when={textOf(block.logo)}>
                      <img src={LOGO(textOf(block.logo))} alt="" width="20" height="20" loading="lazy" />
                    </Show>
                  </a>
                </Show>
              )
            }}
          </For>
        </div>
      </div>
      <h3>{genresTitle()}</h3>
      <Show when={note()}><p class="bio-genre-note">{note()}</p></Show>
      <GenreMap tree={tree()} decaying={decaying()} />
      <Show when={legend()}><p class="bio-genre-legend">{legend()}</p></Show>
      <div class="bio-genre-tags">
        <span class="bio-genre-tags-label">{tagsLabel()}</span>
        <For each={tags()}>
          {(tag, index) => (
            <>
              <span class="bio-genre-tag">{tag}</span>
              {index() < tags().length - 1 ? ' ' : ''}
            </>
          )}
        </For>
      </div>
    </section>
  )
}

function specialKind(type: string): SpecialSectionKind | null {
  if (type === 'special-thanks') return 'thanks'
  if (type === 'special-banner') return 'banner'
  if (type === 'special-webring') return 'webring'
  if (type === 'special-otoring') return 'otoring'
  return null
}

function ModuleView(props: {
  module: ContentModule
  chapter: ContentChapter
  renderDynamic?: DynamicRenderer
  lang: Lang
  embedded?: boolean
}) {
  const dynamic = createMemo(() => props.renderDynamic?.(props.module, props.chapter) ?? null)
  return (
    <Switch>
      <Match when={props.module.type === 'prose'}>
        <Show
          when={props.embedded}
          fallback={
            <section
              class={`bio-section${textOf(props.module.config?.sectionClass) ? ` ${textOf(props.module.config?.sectionClass)}` : ''}`}
              aria-label={props.module.title || 'content'}
            >
              <ProseBody
                blocks={props.module.blocks}
                groupImages={Boolean(props.module.config?.groupImages)}
                listClass={textOf(props.module.config?.listClass) || undefined}
              />
            </section>
          }
        >
          <div class="bio-intro-main">
            <ProseBody blocks={props.module.blocks} groupImages />
          </div>
        </Show>
      </Match>
      <Match when={props.module.type === 'html'}>
        <section
          class="bio-section markdown-content"
          innerHTML={renderSimpleMarkdown(textOf(props.module.config?.html))}
        />
      </Match>
      <Match when={props.module.type === 'gallery'}>
        <section class="bio-section" aria-label={props.module.title || 'gallery'}>
          <Show when={props.module.title}><h2>[ {props.module.title} ]</h2></Show>
          <div class="bio-use-grid">
            <For each={props.module.blocks}>{(block) => <BlockView block={block} />}</For>
          </div>
        </section>
      </Match>
      <Match when={props.module.type === 'link-tree'}>
        <LinkTreeModule module={props.module} />
      </Match>
      <Match when={props.module.type === 'dep-graph'}>
        <Show when={props.module.config?.groups} fallback={dynamic() ?? null}>
          <DepGraphModule module={props.module} />
        </Show>
      </Match>
      <Match when={props.module.type === 'genre-map'}>
        <GenreMapModule module={props.module} />
      </Match>
      <Match when={true}>
        <Show
          when={dynamic()}
          keyed
          fallback={
            <Show when={props.module.blocks.length > 0 || props.module.title}>
              <section class="bio-section" aria-label={props.module.title || props.module.type}>
                <Show when={props.module.title}><h2>[ {props.module.title} ]</h2></Show>
                <ProseBody blocks={props.module.blocks} />
              </section>
            </Show>
          }
        >
          {(content) => content}
        </Show>
      </Match>
    </Switch>
  )
}

function ChapterView(props: {
  chapter: ContentChapter
  renderDynamic?: DynamicRenderer
  lang: Lang
}) {
  const isHero = () => props.chapter.config?.layout === 'hero' && props.chapter.modules.length > 1
  const isBottom = () => props.chapter.config?.layout === 'bottom-row'
  const isSpecial = () =>
    props.chapter.config?.layout === 'special' ||
    props.chapter.modules.some((module) => specialKind(module.type) !== null)
  const mainModule = () => props.chapter.modules[0]
  const sideModules = () => props.chapter.modules.slice(1)
  const specialSpecs = (): SpecialSectionSpec[] =>
    props.chapter.modules.flatMap((module) => {
      const kind = specialKind(module.type)
      if (!kind) return []
      return [{ kind, title: module.title || undefined, config: module.config }]
    })
  return (
    <Switch>
      <Match when={isHero()}>
        <section class="bio-section bio-intro-side-by-side">
          <Show when={mainModule()}>
            {(module) => (
              <div class="bio-intro-main">
                <ProseBody blocks={module().blocks} groupImages />
              </div>
            )}
          </Show>
          <div class="bio-intro-side">
            <div class="home-side-stack">
              <For each={sideModules()}>
                {(module) => (
                  <ModuleView
                    module={module}
                    chapter={props.chapter}
                    renderDynamic={props.renderDynamic}
                    lang={props.lang}
                  />
                )}
              </For>
            </div>
          </div>
        </section>
      </Match>
      <Match when={isBottom()}>
        <div class="home-bottom-row">
          <For each={props.chapter.modules}>
            {(module) => (
              <ModuleView
                module={module}
                chapter={props.chapter}
                renderDynamic={props.renderDynamic}
                lang={props.lang}
              />
            )}
          </For>
        </div>
      </Match>
      <Match when={isSpecial()}>
        <SpecialSections lang={props.lang} showProfile={false} sections={specialSpecs()} />
      </Match>
      <Match when={true}>
        <For each={props.chapter.modules}>
          {(module) => (
            <ModuleView
              module={module}
              chapter={props.chapter}
              renderDynamic={props.renderDynamic}
              lang={props.lang}
            />
          )}
        </For>
      </Match>
    </Switch>
  )
}

export function PageContent(props: {
  page: ContentPage
  lang: Lang
  renderDynamic?: DynamicRenderer
}) {
  return (
    <For each={props.page.chapters}>
      {(chapter) => (
        <ChapterView chapter={chapter} renderDynamic={props.renderDynamic} lang={props.lang} />
      )}
    </For>
  )
}
