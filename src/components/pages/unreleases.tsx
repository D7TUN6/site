import { For, Show, createResource, createSignal } from 'solid-js'
import { EmptyCube } from '@/components/empty-cube'

type Track = { file: string; size: number }
type Unrelease = { slug: string; title: string; artist: string; date: string; tracks: Track[] }

const fetchReleases = async (): Promise<Unrelease[]> => {
  const response = await fetch('/api/unreleases', { cache: 'no-store' })
  if (!response.ok) throw new Error('failed to load unreleases')
  const body = await response.json()
  return body.releases ?? []
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return (bytes / (1024 * 1024 * 1024)).toFixed(2) + ' GiB'
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MiB'
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KiB'
  return bytes + ' B'
}

export function UnreleasesPage(props: { isAdmin: () => boolean }) {
  const [releases, { refetch }] = createResource(fetchReleases)
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  let form: HTMLFormElement | undefined

  const upload = async (event: SubmitEvent) => {
    event.preventDefault()
    if (!form) return
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/unreleases/upload', { method: 'POST', body: new FormData(form) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'upload failed')
      form.reset()
      setMessage('uploaded ' + body.slug)
      await refetch()
    } catch (error) {
      setMessage(String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div class="unreleases-page">
      <h1>unreleases</h1>
      <p class="unreleases-note">raw tracks exactly as uploaded. no conversion, no bitrate games.</p>

      <Show when={props.isAdmin()}>
        <form ref={form} class="unreleases-upload" onSubmit={upload}>
          <input class="form-input" name="title" placeholder="title" required />
          <input class="form-input" name="artist" placeholder="artist" value="d7tun6" />
          <input class="form-input" name="date" type="date" />
          <input class="form-input" name="files" type="file" multiple required />
          <button class="shop-btn" type="submit" disabled={busy()}>
            {busy() ? 'uploading...' : 'upload'}
          </button>
        </form>
        <Show when={message()}>
          <p class="unreleases-message">{message()}</p>
        </Show>
      </Show>

      <Show when={releases()} fallback={<p class="unreleases-note">loading...</p>}>
        <Show when={releases()!.length > 0} fallback={<EmptyCube />}>
          <For each={releases()}>
            {(release) => (
              <section class="unreleases-release">
                <header class="unreleases-head">
                  <div>
                    <h2>{release.title}</h2>
                    <span class="unreleases-meta">
                      {release.artist}
                      <Show when={release.date}> · {release.date}</Show>
                    </span>
                  </div>
                  <a class="shop-btn" href={`/api/unreleases/${release.slug}/zip`}>
                    download zip
                  </a>
                </header>
                <ul class="unreleases-tracks">
                  <For each={release.tracks}>
                    {(track) => (
                      <li>
                        <span class="unreleases-track">{track.file}</span>
                        <span class="unreleases-size">{formatSize(track.size)}</span>
                        <a class="shop-btn" href={`/api/unreleases/${release.slug}/${encodeURIComponent(track.file)}`}>
                          download track
                        </a>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            )}
          </For>
        </Show>
      </Show>
    </div>
  )
}
