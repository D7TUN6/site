import { For, Show, createEffect, createSignal, onCleanup, onMount } from 'solid-js'
import type { Lang } from '@/types/content'
import type { ServerStatus } from '../../../shared/server-status'
import { renderSimpleMarkdown } from '@/lib/simpleMarkdown'
import { useProject } from '@/lib/project-pages'
import { applyProjectMeta } from '@/lib/seo'

export function ServerProjectPage(props: {
  lang: Lang
  slug: string
  navigate: (href: string, event?: MouseEvent) => void
}) {
  const project = useProject(() => props.slug)
  const [status, setStatus] = createSignal<ServerStatus | null>(null)
  const [statusError, setStatusError] = createSignal('')
  const [refreshing, setRefreshing] = createSignal(false)
  const [copied, setCopied] = createSignal(false)
  let timer: number | undefined
  let disposed = false
  let requestId = 0

  const onlineStatus = () => {
    const current = status()
    return current && current.online ? current : null
  }
  const hldsStatus = () => {
    const current = status()
    return current && current.online && current.kind === 'hlds' ? current : null
  }
  const minecraftStatus = () => {
    const current = status()
    return current && current.online && current.kind === 'minecraft' ? current : null
  }
  const offlineError = () => {
    const current = status()
    return current && !current.online ? current.error : ''
  }

  async function fetchStatus(slug: string) {
    if (!slug) return
    const id = ++requestId
    setRefreshing(true)
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(slug)}/status`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      })
      const body = (await res.json().catch(() => null)) as
        | ServerStatus
        | { ok?: boolean; error?: string }
        | null
      if (disposed || id !== requestId || slug !== props.slug) return
      if (!res.ok || !body || typeof body !== 'object' || !('kind' in body)) {
        setStatus(null)
        setStatusError((body as { error?: string } | null)?.error || `status request failed (${res.status})`)
        return
      }
      setStatus(body as ServerStatus)
      setStatusError('')
    } catch (err) {
      if (disposed || id !== requestId) return
      setStatusError(err instanceof Error ? err.message : 'status request failed')
    } finally {
      if (!disposed && id === requestId) setRefreshing(false)
    }
  }

  async function copyAddress() {
    const current = project()
    if (!current) return
    const text = `${current.host}:${current.port}`
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const input = document.createElement('textarea')
      input.value = text
      input.setAttribute('readonly', '')
      input.style.position = 'fixed'
      input.style.opacity = '0'
      document.body.appendChild(input)
      input.select()
      try {
        document.execCommand('copy')
      } catch {}
      document.body.removeChild(input)
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  createEffect(() => {
    const current = project()
    if (current) applyProjectMeta(current)
    const slug = props.slug
    if (!slug) return
    setStatus(null)
    setStatusError('')
    void fetchStatus(slug)
  })

  onMount(() => {
    timer = window.setInterval(() => {
      if (document.visibilityState !== 'hidden' && project()) void fetchStatus(props.slug)
    }, 5000)
  })

  onCleanup(() => {
    disposed = true
    if (timer !== undefined) window.clearInterval(timer)
  })

  return (
    <article class="server-project-page">
      <a
        class="content-link-plain"
        href="/arts/projects"
        onClick={(e) => props.navigate('/arts/projects', e)}
      >
        ← projects
      </a>
      <Show
        when={project()}
        fallback={
          <div class="error-page">
            <h1 class="error-title">project not found</h1>
            <p class="error-text">this project does not exist in the mdx project store.</p>
            <div class="error-actions">
              <a class="shop-btn" href="/arts/projects" onClick={(e) => props.navigate('/arts/projects', e)}>
                back to projects
              </a>
            </div>
          </div>
        }
      >
        {(p) => (
          <>
            <header class="server-project-hero">
              <div class="server-project-cover">
                <Show when={p().image}>
                  <img src={p().image} alt={p().title} loading="eager" decoding="async" />
                </Show>
              </div>
              <div class="server-project-intro">
                <h1>{p().title}</h1>
                <p class="server-project-desc">{p().description}</p>
                <div class="server-project-connect">
                  <span class="server-project-label">ip / port</span>
                  <code class="server-project-ip">
                    {p().host}:{p().port}
                  </code>
                  <button type="button" class="shop-btn shop-btn-secondary" onClick={() => void copyAddress()}>
                    {copied() ? 'copied' : 'copy address'}
                  </button>
                </div>
                <div class="server-project-meta">
                  <span class="server-project-chip">{p().kind === 'hlds' ? 'half-life deathmatch' : 'minecraft java'}</span>
                  <Show when={p().kind === 'hlds'}>
                    <span class="server-project-chip">27015/udp + 27015/tcp</span>
                  </Show>
                  <Show when={p().kind === 'minecraft'}>
                    <span class="server-project-chip">tcp 25565</span>
                  </Show>
                </div>
              </div>
            </header>

            <section class="server-project-status-panel" aria-live="polite">
              <div class="server-project-status-head">
                <div class="server-project-status-summary">
                  <span
                    class={`server-status-badge ${
                      status()?.online ? 'is-online' : status() ? 'is-offline' : 'is-checking'
                    }`}
                  >
                    {status()?.online ? 'online' : status() ? 'offline' : 'checking…'}
                  </span>
                  <span class="server-project-status-updated">
                    {status()
                      ? `updated ${new Date(status()!.checkedAt).toLocaleTimeString()} // auto-refresh 5s`
                      : 'waiting for first live query'}
                  </span>
                </div>
                <button
                  type="button"
                  class="shop-btn shop-btn-secondary"
                  disabled={refreshing()}
                  onClick={() => void fetchStatus(props.slug)}
                >
                  {refreshing() ? 'refreshing…' : 'refresh'}
                </button>
              </div>

              <Show when={statusError()}>
                <p class="checkout-hint">{statusError()}</p>
              </Show>

              <Show when={status()}>
                {(s) => (
                  <Show
                    when={s().online}
                    fallback={
                      <p class="server-project-offline">
                        server is not responding right now{offlineError() ? ` // ${offlineError()}` : ''}
                      </p>
                    }
                  >
                    <div class="server-status-grid">
                      <div class="server-status-cell server-status-online">
                        <span class="server-status-label">status</span>
                        <span class="server-status-value">online</span>
                      </div>
                      <div class="server-status-cell">
                        <span class="server-status-label">players</span>
                        <span class="server-status-value">
                          {onlineStatus()?.players ?? 0} / {onlineStatus()?.maxPlayers ?? 0}
                        </span>
                      </div>
                      <div class="server-status-cell">
                        <span class="server-status-label">ping</span>
                        <span class="server-status-value">{onlineStatus()?.pingMs ?? '—'} ms</span>
                      </div>
                      <Show when={hldsStatus()}>
                        {(h) => (
                          <>
                            <div class="server-status-cell">
                              <span class="server-status-label">map</span>
                              <span class="server-status-value">{h().map || '—'}</span>
                            </div>
                            <div class="server-status-cell">
                              <span class="server-status-label">server name</span>
                              <span class="server-status-value">{h().name || '—'}</span>
                            </div>
                            <div class="server-status-cell">
                              <span class="server-status-label">game</span>
                              <span class="server-status-value">
                                {h().game || 'half-life'} // {h().version || '—'}
                              </span>
                            </div>
                            <div class="server-status-cell">
                              <span class="server-status-label">bots</span>
                              <span class="server-status-value">{h().bots}</span>
                            </div>
                          </>
                        )}
                      </Show>
                      <Show when={minecraftStatus()}>
                        {(m) => (
                          <>
                            <div class="server-status-cell">
                              <span class="server-status-label">version</span>
                              <span class="server-status-value">{m().version.name}</span>
                            </div>
                            <div class="server-status-cell">
                              <span class="server-status-label">protocol</span>
                              <span class="server-status-value">{m().version.protocol}</span>
                            </div>
                            <div class="server-status-cell server-status-cell-wide">
                              <span class="server-status-label">motd</span>
                              <span class="server-status-value">{m().motd || '—'}</span>
                            </div>
                          </>
                        )}
                      </Show>
                    </div>

                    <Show when={hldsStatus()}>
                      {(h) => (
                        <div class="server-project-players">
                          <h2>[ current players ]</h2>
                          <Show
                            when={h().playerList.length > 0}
                            fallback={
                              <p class="server-project-players-empty">
                                {h().players === 0 ? 'no players online' : 'player list unavailable'}
                              </p>
                            }
                          >
                            <ul class="server-status-players">
                              <For each={h().playerList}>
                                {(player) => (
                                  <li>
                                    {player.name}
                                    {` // ${player.score}`}
                                  </li>
                                )}
                              </For>
                            </ul>
                          </Show>
                        </div>
                      )}
                    </Show>

                    <Show when={minecraftStatus()}>
                      {(m) => (
                        <div class="server-project-players">
                          <h2>[ current players ]</h2>
                          <Show
                            when={m().playerNames.length > 0}
                            fallback={
                              <p class="server-project-players-empty">
                                {m().players === 0 ? 'no players online' : 'player list hidden by server'}
                              </p>
                            }
                          >
                            <ul class="server-status-players">
                              <For each={m().playerNames}>{(name) => <li>{name}</li>}</For>
                            </ul>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </Show>
                )}
              </Show>
            </section>

            <Show when={p().body}>
              <section class="server-project-body markdown-content" innerHTML={renderSimpleMarkdown(p().body)} />
            </Show>
          </>
        )}
      </Show>
    </article>
  )
}
