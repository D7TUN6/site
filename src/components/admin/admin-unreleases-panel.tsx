import { For, Show, createResource, createSignal } from 'solid-js'
import { Button, Field, Input } from '@/components/ui'
import type { Lang } from '@/types/content'

type Track = { file: string; size: number }
type Unrelease = { slug: string; title: string; artist: string; date: string; tracks: Track[] }

const fetchReleases = async (): Promise<Unrelease[]> => {
  const response = await fetch('/api/unreleases', { cache: 'no-store' })
  if (!response.ok) throw new Error('failed to load unreleases')
  return (await response.json()).releases ?? []
}

export function AdminUnreleasesPanel(_props: { lang: Lang }) {
  const [releases, { refetch }] = createResource(fetchReleases)
  const [busy, setBusy] = createSignal(false)
  const [message, setMessage] = createSignal('')
  const [picked, setPicked] = createSignal<string[]>([])
  const [confirming, setConfirming] = createSignal<string | null>(null)
  let form: HTMLFormElement | undefined
  let fileInput: HTMLInputElement | undefined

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
      setPicked([])
      setMessage('uploaded ' + body.slug)
      await refetch()
    } catch (error) {
      setMessage(String(error))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (slug: string) => {
    if (confirming() !== slug) {
      setConfirming(slug)
      return
    }
    setConfirming(null)
    setBusy(true)
    try {
      const response = await fetch('/api/unreleases/' + encodeURIComponent(slug), { method: 'DELETE' })
      if (!response.ok) throw new Error('delete failed')
      setMessage('deleted ' + slug)
      await refetch()
    } catch (error) {
      setMessage(String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section class="admin-unreleases">
      <h2 class="admin-table-title">unreleases</h2>
      <p class="admin-table-meta">raw originals, any format. uploads appear immediately.</p>

      <form ref={form} class="admin-unreleases-form" onSubmit={upload}>
        <Field label="title">
          <Input name="title" placeholder="release title" required />
        </Field>
        <Field label="artist">
          <Input name="artist" value="d7tun6" />
        </Field>
        <Field label="date">
          <Input name="date" placeholder="yyyy-mm-dd" inputmode="numeric" />
        </Field>
        <div class="form-field">
          <span class="form-label">files</span>
          <input
            ref={fileInput}
            name="files"
            type="file"
            multiple
            hidden
            onChange={(event) => setPicked(Array.from(event.currentTarget.files ?? []).map((file) => file.name))}
          />
          <div class="admin-unreleases-picker">
            <Button type="button" variant="secondary" onClick={() => fileInput?.click()}>
              select files
            </Button>
            <span class="admin-unreleases-picked">
              {picked().length > 0 ? picked().join(', ') : 'no files selected'}
            </span>
          </div>
        </div>
        <Button type="submit" loading={busy()} disabled={picked().length === 0}>
          upload
        </Button>
      </form>
      <Show when={message()}>
        <p class="admin-table-meta">{message()}</p>
      </Show>

      <div class="admin-table-scroll">
        <table class="admin-table">
          <thead>
            <tr>
              <th class="admin-cell admin-cell--head">release</th>
              <th class="admin-cell admin-cell--head">date</th>
              <th class="admin-cell admin-cell--head">tracks</th>
              <th class="admin-cell admin-cell--head">actions</th>
            </tr>
          </thead>
          <tbody>
            <For each={releases() ?? []}>
              {(release) => (
                <tr class="admin-row">
                  <td class="admin-cell">
                    {release.title}
                    <span class="admin-table-meta"> {release.artist}</span>
                  </td>
                  <td class="admin-cell">{release.date || '-'}</td>
                  <td class="admin-cell">{release.tracks.length}</td>
                  <td class="admin-cell">
                    <Button variant="danger" size="sm" loading={busy()} onClick={() => void remove(release.slug)}>
                      {confirming() === release.slug ? 'confirm delete' : 'delete'}
                    </Button>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </section>
  )
}
