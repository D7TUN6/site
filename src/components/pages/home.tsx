import { createEffect, createMemo, createSignal, For, Show, onCleanup } from 'solid-js'
import { getAllReleases } from '@/lib/releaseManifest.js'
import { getAllNewsPosts, getAllBlogPosts } from '@/lib/blog'
import {
  getHomeSystem,
  getHomeProduction,
  type HomeSystem,
  type ProductionStatus,
  type ProductionService,
} from '@/lib/api/home'
import type { Lang, ReleaseEntry } from '@/types/content'
import { HomeBlockTitle, ModuleOffline } from '../home-module-chrome'
import { LOGO } from '../whois-rich'
import { NowListeningModule } from '../now-listening-module'
import { PageContent } from '../page-content'
import { usePageContent } from '@/lib/content-pages'
import type { ContentModule } from '../../../shared/content-model'

const BAR_WIDTH = 16

// The first data fill for each home section lands on its own macrotask,
// spaced a few hundred ms apart, so the module commits never stack into a
// single long task with hydration. Intervals keep calling live.
let firstLoadScheduled = 0
function scheduleFirstLoad(fn: () => void) {
  const slot = 150 + (firstLoadScheduled++ % 6) * 150
  window.setTimeout(fn, slot)
}

type HomeNavigate = (href: string, event?: MouseEvent) => void

function asciiBar(frac: number, width = BAR_WIDTH): { on: string; off: string; frac01: number } {
  const value = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0))
  const filled = Math.round(value * width)
  const on = '\u2588'.repeat(filled)
  const off = '\u00b7'.repeat(width - filled)
  return { on, off, frac01: value }
}

function fmtUptime(sec: number): string {
  if (!Number.isFinite(sec)) return '--'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

const YEKT_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Yekaterinburg',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function fmtClock(timestamp: number): string {
  return YEKT_CLOCK.format(timestamp)
}

// ── System status ───────────────────────────────────────────────

type SystemCopy = {
  uptimeSite: string
  uptimeHost: string
  load: string
  cpu: string
  cores: string
  model: string
  mem: string
  memUsed: string
  activeNodes: string
  nixos: string
  waiting: string
  unreachable: string
}

export function systemCopy(_lang: Lang): SystemCopy {
  return {
        uptimeSite: 'uptime site',
        uptimeHost: 'uptime host',
        load: 'load 1/5/15',
        cpu: 'cpu',
        cores: 'cores',
        model: 'model',
        mem: 'mem',
        memUsed: 'mem used',
        activeNodes: 'watching souls',
        nixos: 'nixos',
        waiting: 'waiting…',
        unreachable: 'system metrics unreachable',
      }
}

// Renders every metric row from the very first paint so the block keeps a
// stable height; missing data shows `--` instead of growing the layout.
export function SystemRows(props: { data: () => HomeSystem | null; copy: SystemCopy }) {
  const d = createMemo(() => props.data())
  const memBar = () => asciiBar(d() ? d()!.mem.usedPercent / 100 : 0)
  const cpuBar = () => asciiBar(d() ? d()!.cpuPercent / 100 : 0)
  return (
    <div class="home-rows">
      <div class="home-row">
        <span class="home-row-label">{props.copy.uptimeSite}</span>
        <span class="home-row-value">{d() ? fmtUptime(d()!.serverUptimeSec) : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.uptimeHost}</span>
        <span class="home-row-value">{d() ? fmtUptime(d()!.hostUptimeSec) : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.load}</span>
        <span class="home-row-value">
          {d() ? `${d()!.loadavg.one} / ${d()!.loadavg.five} / ${d()!.loadavg.fifteen}` : '--'}
        </span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.cpu}</span>
        <span class="home-row-meter">
          <span class="dbar-on">{cpuBar().on}</span>
          <span class="dbar-off">{cpuBar().off}</span>
        </span>
        <span class="home-row-pct">{d() ? `${d()!.cpuPercent}%` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.cores}</span>
        <span class="home-row-value">{d() ? `${d()!.cpuCount} (${d()!.cpuParallelism} Parallel)` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.model}</span>
        <span class="home-row-value">{d() ? d()!.cpuModel : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.mem}</span>
        <span class="home-row-value">{d() ? `${d()!.mem.usedMb}MB / ${d()!.mem.totalMb}MB` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.memUsed}</span>
        <span class="home-row-meter">
          <span class="dbar-on">{memBar().on}</span>
          <span class="dbar-off">{memBar().off}</span>
        </span>
        <span class="home-row-pct">{d() ? `${d()!.mem.usedPercent}%` : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.activeNodes}</span>
        <span class="home-row-value">{d() ? d()!.activeNodes : '--'}</span>
      </div>
      <div class="home-row">
        <span class="home-row-label">{props.copy.nixos}</span>
        <span class="home-row-value">{d() ? (d()!.nixos.hash ?? 'unknown') : '--'}</span>
      </div>
    </div>
  )
}

function SystemBlock(props: { lang: Lang }) {
  const [sys, setSys] = createSignal<HomeSystem | null>(null)
  const [err, setErr] = createSignal(false)
  const [tick, setTick] = createSignal(Date.now())

  createEffect(() => {
    let alive = true
    let pending: number | undefined
    const load = () => {
      getHomeSystem()
        .then((data) => {
          if (!alive) return
          // Land the first fill on its own macrotask so the initial module
          // commits (system/github/production) don't stack into one long task.
          window.clearTimeout(pending)
          pending = window.setTimeout(() => {
            if (alive) {
              setSys(data)
              setErr(false)
            }
          }, 0)
        })
        .catch(() => {
          if (alive) setErr(true)
        })
    }
    scheduleFirstLoad(load)
    const iv = setInterval(load, 5000)
    const clock = setInterval(() => setTick(Date.now()), 1000)
    onCleanup(() => {
      alive = false
      window.clearTimeout(pending)
      clearInterval(iv)
      clearInterval(clock)
    })
  })

  return (
    <section class="home-block" data-crt-live="true" aria-label="Server status">
      <HomeBlockTitle right={fmtClock(tick())}>server status</HomeBlockTitle>
      <Show when={err() && !sys()} fallback={<SystemRows data={sys} copy={systemCopy(props.lang)} />}>
        <ModuleOffline kind="system" lang={props.lang} />
      </Show>
    </section>
  )
}

// ── Feed (news + blog) ─────────────────────────────────────────

function BlogFeedSkeleton() {
  return (
    <ul class="home-feed-list" aria-hidden="true">
      {Array.from({ length: 3 }, () => (
        <li>
          <span class="home-feed-ph">―――――――</span>
          <span class="home-feed-date">…</span>
        </li>
      ))}
    </ul>
  )
}

function FeedBlock(props: { lang: Lang; navigate: HomeNavigate }) {
  const news = () => getAllNewsPosts(props.lang).slice(0, 8)
  const blog = () => getAllBlogPosts(props.lang).slice(0, 8)

  return (
    <section class="home-block" aria-label="Feed">
      <HomeBlockTitle>feed</HomeBlockTitle>
      <Show when={news().length > 0}>
        <div class="home-feed-group">{'news'}</div>
        <ul class="home-feed-list">
          <For each={news()}>
            {(post) => (
              <li>
                <a
                  href={`/media-space/news/${post.slug}`}
                  onClick={(e) => props.navigate(`/media-space/news/${post.slug}`, e)}
                >
                  {post.title}
                </a>
                <span class="home-feed-date">{post.publishedAt}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="home-feed-group">{'blog'}</div>
      <Show when={blog().length > 0} fallback={<BlogFeedSkeleton />}>
        <ul class="home-feed-list">
          <For each={blog()}>
            {(post) => (
              <li>
                <a
                  href={`/media-space/blog/${post.slug}`}
                  onClick={(e) => props.navigate(`/media-space/blog/${post.slug}`, e)}
                >
                  {post.title}
                </a>
                <span class="home-feed-date">{post.publishedAt}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={news().length === 0 && blog().length === 0}>
        <pre class="home-ascii">feed empty</pre>
      </Show>
    </section>
  )
}

// ── Discography index ──────────────────────────────────────────

function DiscographyBlock(props: { lang: Lang; navigate: HomeNavigate }) {
  const releases = () => getAllReleases().filter((r) => !(r as ReleaseEntry & { hidden?: boolean }).hidden)

  return (
    <section class="home-block home-block-wide" aria-label="Discography">
      <HomeBlockTitle right={`${releases().length} release${releases().length === 1 ? '' : 's'}`}>
        discography
      </HomeBlockTitle>
      <Show when={releases().length > 0} fallback={<pre class="home-ascii">no releases yet</pre>}>
        <ul class="home-disk-list">
          <For each={releases()}>
            {(release) => (
              <li>
                <span class="home-disk-date">{release.releaseDate}</span>
                <span class="home-disk-type">{String(release.releaseType || 'album').toUpperCase()}</span>
                <a
                  href={`/arts/music/${release.slug}`}
                  onClick={(e) => props.navigate(`/arts/music/${release.slug}`, e)}
                >
                  {release.albumName}
                </a>
                <span class="home-disk-count">{release.tracks.length} trk</span>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  )
}

// ── Dotfiles / repos ─────────────────────────────────────────


const PROD_GROUP_LABELS: Record<string, string> = {
  bots: 'telegram / bots',
  combox: 'combox',
  minecraft: 'minecraft',
  media: 'media / dl',
  edge: 'edge / proxy',
  ai: 'ai',
  data: 'data',
}

const PROD_STATE_GLYPH: Record<ProductionService['state'], string> = {
  up: 'UP',
  down: 'DN',
  error: 'ERR',
}

type ProdCopy = { waiting: string; cached: string; unreachable: string }

function prodCopy(_lang: Lang): ProdCopy {
  return {
        waiting: 'waiting…',
        cached: 'cached',
        unreachable: 'production status unreachable',
      }
}

function ProdGroupRows(props: { groups: () => ProductionService[][] }) {
  return (
    <>
      <For each={props.groups()}>
        {(services) => {
          const group = services[0]?.group ?? '--'
          return (
            <>
              <div class="home-prod-group">{PROD_GROUP_LABELS[group] ?? group}</div>
              <For each={services}>
                {(s) => (
                  <div class={`home-prod-row home-prod-${s.state}`}>
                    <span class="home-prod-status">{PROD_STATE_GLYPH[s.state]}</span>
                    <span class="home-prod-name">{s.name}</span>
                    <span class="home-prod-uptime">{s.state === 'up' ? fmtUptime(s.uptimeSec) : '--'}</span>
                  </div>
                )}
              </For>
            </>
          )
        }}
      </For>
    </>
  )
}

// Placeholder rows matching the usual production layout (group headers + per-group
// service counts) so the populated table swaps in-place without reflowing the
// grid.  A service added/removed shifts the section by a single row at most.
const PROD_SKELETON_GROUPS: readonly (readonly [string, number])[] = [
  ['telegram / bots', 8],
  ['combox', 9],
  ['minecraft', 3],
  ['media / dl', 2],
  ['edge / proxy', 4],
  ['data', 1],
  ['radio', 2],
]

export function ProductionSkeleton() {
  return (
    <div class="home-prod" data-crt-live="true" aria-hidden="true">
      <For each={PROD_SKELETON_GROUPS}>
        {([label, rows]) => (
          <>
            <div class="home-prod-group">{label}</div>
            <For each={Array.from({ length: rows })}>
              {() => (
                <div class="home-prod-row home-prod-up">
                  <span class="home-prod-status">UP</span>
                  <span class="home-prod-name home-feed-ph">――――――――――</span>
                  <span class="home-prod-uptime">――――</span>
                </div>
              )}
            </For>
          </>
        )}
      </For>
    </div>
  )
}

function ProductionStatusBlock(props: { lang: Lang }) {
  const [data, setData] = createSignal<ProductionStatus | null>(null)
  const [err, setErr] = createSignal(false)
  let consecutiveFailures = 0

  createEffect(() => {
    let alive = true
    const load = () => {
      getHomeProduction()
        .then((d) => {
          if (!alive) return
          setData(d)
          setErr(false)
          consecutiveFailures = 0
        })
        .catch(() => {
          if (!alive) return
          consecutiveFailures += 1
          if (consecutiveFailures >= 3) setErr(true)
        })
    }
    scheduleFirstLoad(load)
    const iv = setInterval(load, 10_000)
    onCleanup(() => {
      alive = false
      clearInterval(iv)
    })
  })

  const copy = () => prodCopy(props.lang)

  const services = createMemo(() => (data()?.services ?? []).filter((s) => s.group !== 'ai'))

  const groups = createMemo(() => {
    const out: ProductionService[][] = []
    for (const s of services()) {
      const tail = out[out.length - 1]
      if (!tail || tail[0].group !== s.group) out.push([s])
      else tail.push(s)
    }
    return out
  })

  const stats = createMemo(() => {
    const rows = services()
    const up = rows.filter((s) => s.state === 'up').length
    return { up, total: rows.length }
  })

  return (
    <section class="home-block" aria-label="Production status">
      <HomeBlockTitle
        right={data()?.stale ? copy().cached : stats().total ? `${stats().up}/${stats().total} up` : undefined}
      >
        production / status
      </HomeBlockTitle>
      <Show
        when={err() && !data()}
        fallback={
          <Show when={data()} fallback={<ProductionSkeleton />}>
            <div class="home-prod" data-crt-live="true">
              <ProdGroupRows groups={groups} />
            </div>
          </Show>
        }
      >
        <ModuleOffline kind="production" lang={props.lang} />
      </Show>
    </section>
  )
}

// ── Links ──────────────────────────────────────────────────────

function LinksBlock(props: { module: ContentModule }) {
  const links = () =>
    props.module.blocks.filter((block) => block.type === 'link' && typeof block.href === 'string' && block.href)
  return (
    <section class="home-block home-block-links" aria-label={props.module.title || 'links'}>
      <HomeBlockTitle>{props.module.title || 'links'}</HomeBlockTitle>
      <div class="bio-platforms">
        <For each={links()}>
          {(block) => {
            const label = () => (typeof block.label === 'string' && block.label) || String(block.href)
            const href = () => String(block.href)
            const external = () => !href().startsWith('/') && !href().startsWith('mailto:')
            return (
              <a
                class="bio-platform"
                href={href()}
                target={external() ? '_blank' : undefined}
                rel={external() ? 'noopener noreferrer' : undefined}
                aria-label={label()}
                title={label()}
              >
                <Show when={typeof block.logo === 'string' && block.logo}>
                  <img src={LOGO(String(block.logo))} alt="" width="20" height="20" loading="lazy" />
                </Show>
              </a>
            )
          }}
        </For>
      </div>
    </section>
  )
}

// ── Page ───────────────────────────────────────────────────────

export function HomePage(props: { lang: Lang; navigate: HomeNavigate }) {
  const page = usePageContent('whois')
  const renderDynamic = (module: ContentModule) => {
    switch (module.type) {
      case 'now-listening':
        return <NowListeningModule lang={props.lang} />
      case 'system-status':
        return <SystemBlock lang={props.lang} />
      case 'links':
        return <LinksBlock module={module} />
      case 'discography':
        return <DiscographyBlock lang={props.lang} navigate={props.navigate} />
      case 'feed':
        return <FeedBlock lang={props.lang} navigate={props.navigate} />
      case 'production-status':
        return <ProductionStatusBlock lang={props.lang} />
      default:
        return null
    }
  }
  return (
    <div class="home-page">
      <h1 class="sr-only">home</h1>
      <PageContent page={page()} lang={props.lang} renderDynamic={renderDynamic} />
    </div>
  )
}
