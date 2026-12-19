import { Show } from 'solid-js'
import { MusicPage } from './music'
import { RadioPage } from './radio'
import { VideoPage } from './videos'
import { GalleryPage } from './gallery'
import type { Lang } from '@/types/content'
import type { PublicConfig } from '@/lib/api/config'

export function MyArtsPage(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
  publicConfig?: PublicConfig | null
}) {
  return (
    <div class="my-arts-page">
      <h1>my arts</h1>
      <Show when={props.publicConfig?.features?.releases !== false}>
        <section aria-label="music">
          <MusicPage lang={props.lang} navigate={props.navigate} publicConfig={props.publicConfig} />
        </section>
      </Show>
      <Show when={props.publicConfig?.features?.radio !== false}>
        <section aria-label="radio">
          <RadioPage lang={props.lang} />
        </section>
      </Show>
      <Show when={props.publicConfig?.features?.video !== false}>
        <section aria-label="video">
          <VideoPage lang={props.lang} navigate={props.navigate} />
        </section>
      </Show>
      <Show when={props.publicConfig?.features?.gallery !== false}>
        <section aria-label="gallery">
          <GalleryPage lang={props.lang} navigate={props.navigate} />
        </section>
      </Show>
    </div>
  )
}
