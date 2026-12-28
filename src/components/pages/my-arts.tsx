import { For, Show, createEffect, createMemo } from 'solid-js'
import { MusicPage } from './music'
import { RadioPage } from './radio'
import { VideoPage } from './videos'
import { GalleryPage } from './gallery'
import { ProjectsIndex } from '../projects-index'
import { VisualizerModule } from '../visualizer-module'
import { PageContent } from '../page-content'
import { usePageContent } from '@/lib/content-pages'
import type { ContentModule } from '../../../shared/content-model'
import { writeTab } from '@/lib/tabMemory'
import type { Lang } from '@/types/content'
import type { PublicConfig } from '@/lib/api/config'

type ArtsTab = 'music' | 'projects' | 'radio' | 'video' | 'gallery'

const TABS: Array<{ id: ArtsTab; label: string; feature: 'releases' | 'projects' | 'radio' | 'video' | 'gallery' }> = [
  { id: 'music', label: 'music', feature: 'releases' },
  { id: 'projects', label: 'projects', feature: 'projects' },
  { id: 'radio', label: 'radio', feature: 'radio' },
  { id: 'video', label: 'video', feature: 'video' },
  { id: 'gallery', label: 'gallery', feature: 'gallery' },
]

export function MyArtsPage(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
  publicConfig?: PublicConfig | null
  initialTab?: ArtsTab
}) {
  const tab = () => props.initialTab ?? 'music'
  const choose = (next: ArtsTab) => {
    writeTab('my-stuff', next)
    props.navigate(`/arts/${next}`)
  }
  const available = createMemo(() =>
    TABS.filter((entry) => props.publicConfig?.features?.[entry.feature] !== false),
  )
  const page = usePageContent(() => `my-stuff.${tab()}`)
  createEffect(() => {
    const tabs = available()
    if (tabs.length > 0 && !tabs.some((entry) => entry.id === tab())) {
      props.navigate(`/arts/${tabs[0].id}`)
    }
  })
  const renderDynamic = (module: ContentModule) => {
    if (module.type === 'music' && props.publicConfig?.features?.releases !== false) {
      return (
        <section aria-label="music">
          <MusicPage lang={props.lang} navigate={props.navigate} publicConfig={props.publicConfig} />
        </section>
      )
    }
    if (module.type === 'projects' && props.publicConfig?.features?.projects !== false) {
      return (
        <section aria-label="projects">
          <ProjectsIndex lang={props.lang} navigate={props.navigate} showTitle={false} />
        </section>
      )
    }
    if (module.type === 'radio' && props.publicConfig?.features?.radio !== false) {
      return (
        <section aria-label="radio">
          <RadioPage lang={props.lang} />
        </section>
      )
    }
    if (module.type === 'video' && props.publicConfig?.features?.video !== false) {
      return (
        <section aria-label="video">
          <VideoPage lang={props.lang} navigate={props.navigate} />
        </section>
      )
    }
    if (module.type === 'gallery-page' && props.publicConfig?.features?.gallery !== false) {
      return (
        <section aria-label="gallery">
          <GalleryPage lang={props.lang} navigate={props.navigate} />
        </section>
      )
    }
    return null
  }
  return (
    <div class="my-arts-page">
      <div class="my-arts-top" classList={{ 'has-visualizer': tab() === 'music' }}>
        <div class="my-arts-top-nav">
          <h1>my stuff</h1>
          <div class="media-space-switch" role="tablist" aria-label="my stuff">
            <For each={available()}>
              {(entry) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab() === entry.id}
                  class={`shop-btn${tab() === entry.id ? ' is-active' : ''}`}
                  onClick={() => choose(entry.id)}
                >
                  {entry.label}
                </button>
              )}
            </For>
          </div>
        </div>
        <Show when={tab() === 'music' && props.publicConfig?.features?.releases !== false}>
          <VisualizerModule lang={props.lang} navigate={props.navigate} />
        </Show>
      </div>
      <PageContent page={page()} lang={props.lang} renderDynamic={renderDynamic} />
    </div>
  )
}
