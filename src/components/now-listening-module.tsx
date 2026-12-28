import { Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import { HomeBlockTitle, ModuleOffline } from './home-module-chrome'
import type { Lang } from '@/types/content'

export type NowListeningState = {
  playing: boolean
  title: string
  artist: string
  album?: string
  source: string
  status: 'playing' | 'paused'
  lengthMs?: number | null
  positionMs?: number | null
  tsMs: number
  confidence?: number
  verified?: boolean
  coverUrl?: string | null
}

type NowListeningResponse = {
  ok: true
  state: NowListeningState | null
  stale: boolean
  serverTsMs: number
}

function fmtTime(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '--:--'
  const total = Math.floor(ms / 1000)
  const s = total % 60
  if (total >= 3600) {
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${Math.floor(total / 60)}:${String(s).padStart(2, '0')}`
}

export function NowListeningModule(props: { lang: Lang }) {
  const [state, setState] = createSignal<NowListeningState | null>(null)
  const [phase, setPhase] = createSignal<'loading' | 'ok' | 'error'>('loading')
  const [clock, setClock] = createSignal(Date.now())
  const [coverFailed, setCoverFailed] = createSignal(false)

  let alive = true
  let pending = 0

  const load = async () => {
    window.clearTimeout(pending)
    try {
      const res = await fetch('/api/nowplaying', { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as NowListeningResponse
      if (!alive) return
      setState(data.stale ? null : data.state)
      setPhase('ok')
    } catch {
      if (!alive) return
      setPhase('error')
    }
    if (alive) pending = window.setTimeout(load, 2000)
  }

  onMount(() => {
    load()
    const tick = window.setInterval(() => setClock(Date.now()), 1000)
    onCleanup(() => {
      alive = false
      window.clearTimeout(pending)
      window.clearInterval(tick)
    })
  })

  const current = () => state()
  const isRenoise = () => current()?.source === 'renoise'
  const hasProgress = () => {
    const s = current()
    if (!s || isRenoise()) return false
    return typeof s.lengthMs === 'number' && s.lengthMs > 0 && typeof s.positionMs === 'number'
  }
  const elapsedMs = () => {
    const s = current()
    if (!s || typeof s.positionMs !== 'number') return 0
    const advanced = Math.max(0, clock() - s.tsMs)
    const raw = s.positionMs + advanced
    return typeof s.lengthMs === 'number' && s.lengthMs > 0 ? Math.min(raw, s.lengthMs) : raw
  }
  const progressPct = () => {
    const s = current()
    if (!hasProgress() || !s || !s.lengthMs) return 0
    return Math.max(0, Math.min(100, (elapsedMs() / s.lengthMs) * 100))
  }

  createEffect(() => {
    void current()?.coverUrl
    setCoverFailed(false)
  })

  return (
    <section class="home-block home-block-now now-listening-module" aria-label="What I'm listening to now">
      <HomeBlockTitle right={current() ? `${current()!.source}${current()!.status === 'paused' ? ' · paused' : ''}` : undefined}>
        listening now to..
      </HomeBlockTitle>
      <Show
        when={phase() === 'ok'}
        fallback={
          <Show
            when={phase() === 'error'}
            fallback={<div class="now-listening-status">[ connecting... ]</div>}
          >
            <div class="now-listening-status">
              <span>[ signal lost ]</span>
              <button class="home-now-nominal" type="button" onClick={load}>
                {'> retry'}
              </button>
            </div>
          </Show>
        }
      >
        <Show
          when={current()}
          fallback={<ModuleOffline kind="now-listening" lang={props.lang} label="[D7TUN6 is taking a nap..]" sleepingCat />}
        >
          {(s) => (
            <div class="radio-now-playing now-listening-card">
              <Show
                when={isRenoise()}
                fallback={
                  <Show
                    when={s().coverUrl && !coverFailed()}
                    fallback={
                      <img
                        class="radio-now-cover now-listening-cover-missing"
                        src="/media/image/no-cover.webp"
                        alt=""
                        width="96"
                        height="96"
                      />
                    }
                  >
                    <img
                      class="radio-now-cover"
                      src={`${s().coverUrl}?ts=${s().tsMs}`}
                      width="96"
                      height="96"
                      alt={`cover for ${s().title}`}
                      onError={() => setCoverFailed(true)}
                    />
                  </Show>
                }
              >
                <img
                  class="radio-now-cover now-listening-renoise-logo"
                  src="/media/image/bio/logos/renoise.png"
                  width="96"
                  height="96"
                  alt="Renoise logo"
                />
              </Show>
              <div class="radio-now-info">
                <p class="radio-now-track">{s().title}</p>
                <Show when={!isRenoise()}>
                  <p class="radio-now-artist">{s().artist}</p>
                </Show>
                <Show when={hasProgress()}>
                  <div class="radio-now-progress now-listening-progress">
                    <span class="radio-now-elapsed">{fmtTime(elapsedMs())}</span>
                    <div
                      class="radio-now-bar"
                      role="progressbar"
                      aria-label="Track progress"
                      aria-valuemin={0}
                      aria-valuemax={Math.round((s().lengthMs ?? 0) / 1000)}
                      aria-valuenow={Math.round(elapsedMs() / 1000)}
                    >
                      <span class="radio-now-bar-fill" style={`width:${progressPct()}%`} />
                    </div>
                    <span class="radio-now-duration">{fmtTime(s().lengthMs)}</span>
                  </div>
                </Show>
                <Show when={isRenoise()}>
                  <p class="now-listening-time">
                    <span>{`${Math.floor(elapsedMs() / 3_600_000)}h`}</span>
                  </p>
                </Show>
                <Show when={!isRenoise() && !hasProgress() && (typeof s().positionMs === 'number' || typeof s().lengthMs === 'number')}>
                  <p class="now-listening-time">
                    <Show when={typeof s().positionMs === 'number'}>
                      <span>{fmtTime(elapsedMs())}</span>
                    </Show>
                    <Show when={typeof s().lengthMs === 'number'}>
                      <span>{` / ${fmtTime(s().lengthMs)}`}</span>
                    </Show>
                  </p>
                </Show>
              </div>
            </div>
          )}
        </Show>
      </Show>
    </section>
  )
}
