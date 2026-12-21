import { For, Show, createResource } from 'solid-js'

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

export function UnreleasesPage() {
  const [releases] = createResource(fetchReleases)

  return (
    <div class="unreleases-page">
      <h1>unreleases</h1>
      <p class="unreleases-note">raw tracks exactly as uploaded. no conversion, no bitrate games.</p>

      <Show when={releases()} fallback={<p class="unreleases-note">loading...</p>}>
        <Show when={releases()!.length > 0} fallback={<p class="unreleases-note">nothing here yet.</p>}>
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
