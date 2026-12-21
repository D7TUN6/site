import { For, Show, createMemo, createResource, createSignal } from 'solid-js'
import { getGalleryEntries, getGalleryEntry } from '@/lib/api/gallery'
import { useLightboxScroll } from '@/hooks/useLightboxScroll'
import { UiSelect, type UiSelectOption } from '@/components/ui-select'
import { SkeletonBlock } from '@/components/skeleton'
import type { Lang } from '@/types/content'

import { EmptyCube } from '@/components/empty-cube'
import { ProgressiveImage } from '@/components/progressive-image'
export function GalleryPage(props: { lang: Lang; navigate: (href: string, event?: MouseEvent) => void }) {
  const [entries] = createResource(() => getGalleryEntries())
  const [tagFilter, setTagFilter] = createSignal('all')

  const allTags = createMemo(() => {
    const data = entries()
    if (!data) return []
    const tags = new Set<string>()
    for (const e of data.entries) for (const t of e.tags) tags.add(t)
    return [...tags].sort()
  })

  const tagOptions = createMemo<UiSelectOption[]>(() => [
    { value: 'all', label: 'all' },
    ...allTags().map((tag) => ({ value: tag, label: tag })),
  ])

  const filtered = createMemo(() => {
    const data = entries()
    if (!data) return []
    const tag = tagFilter()
    return tag === 'all' ? data.entries : data.entries.filter((e) => e.tags.includes(tag))
  })

  return (
    <>
      <h1>{'gallery'}</h1>
      <Show
        when={!entries.loading}
        fallback={
          <div>
            <div class="shop-filters">
              <div class="form-field shop-filter">
                <SkeletonBlock height="11px" width="48px" class="sk-mb-5" />
                <SkeletonBlock height="30px" />
              </div>
            </div>
            <div class="skeleton-grid skeleton-grid--gallery">
              {Array.from({ length: 8 }, () => (
                <div class="gallery-card" aria-hidden="true">
                  <SkeletonBlock height="0" class="sk-cover-75" />
                  <div class="sk-pad-y-6">
                    <SkeletonBlock height="10px" width="70%" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        }
      >
        <Show when={allTags().length > 0}>
          <div class="shop-filters">
            <label class="form-field shop-filter">
              <span class="form-label">{'tags'}</span>
              <UiSelect
                modelValue={tagFilter()}
                options={tagOptions()}
                onChange={(v) => setTagFilter(v)}
                ariaLabel={'tags'}
              />
            </label>
          </div>
        </Show>

        <Show
          when={filtered().length > 0}
          fallback={<EmptyCube />}
        >
          <div class="gallery-grid">
            <For each={filtered()}>
              {(entry) => (
                <div class="gallery-card">
                  <a
                    href={`/${props.lang}/gallery/${entry.slug}`}
                    onClick={(e) => props.navigate(`/${props.lang}/gallery/${entry.slug}`, e)}
                  >
                    <ProgressiveImage
                      imgClass="gallery-card-cover"
                      src={entry.cover || (entry.images[0] ? `/media/gallery/${entry.slug}/${entry.images[0]}` : '')}
                      alt={entry.title}
                    />
                    <span class="gallery-card-title">{entry.title}</span>
                  </a>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Show>
    </>
  )
}

export function GalleryEntryPage(props: {
  lang: Lang
  slug: string
  navigate: (href: string, event?: MouseEvent) => void
  back: string
}) {
  const [data] = createResource(
    () => props.slug,
    (slug) => getGalleryEntry(slug),
  )
  const [lightbox, setLightbox] = createSignal<number | null>(null)
  const images = () => data()?.entry.images ?? []
  useLightboxScroll(
    () => lightbox() !== null,
    () => images().length,
    (delta) =>
      setLightbox((current) => {
        if (current === null || images().length === 0) return current
        return (current + delta + images().length) % images().length
      }),
  )

  return (
    <Show
      when={data()}
      fallback={
        <div class="sk-col sk-gap-11">
          <SkeletonBlock height="11px" width="80px" />
          <SkeletonBlock height="22px" width="50%" />
          <div class="skeleton-grid skeleton-grid--gallery">
            {Array.from({ length: 6 }, () => (
              <SkeletonBlock height="0" class="sk-cover-75" />
            ))}
          </div>
        </div>
      }
    >
      {(d) => {
        const entry = () => d().entry
        return (
          <>
            <a
              class="content-link-plain"
              href={`/${props.lang}/gallery`}
              onClick={(e) => props.navigate(`/${props.lang}/gallery`, e)}
            >
              {props.back}
            </a>
            <h1>{entry().title}</h1>
            <Show when={entry().tags.length > 0}>
              <div class="gallery-tags">
                <For each={entry().tags}>{(tag) => <span class="gallery-tag">{tag}</span>}</For>
              </div>
            </Show>
            <div class="gallery-detail-grid">
              <For each={images()}>
                {(img, i) => (
                  <span onClick={() => setLightbox(i())}>
                    <ProgressiveImage
                      imgClass="gallery-detail-img"
                      src={`/media/gallery/${entry().slug}/${img}`}
                      alt=""
                    />
                  </span>
                )}
              </For>
            </div>
            <Show when={lightbox() !== null}>
              <div class="lightbox-overlay" onClick={() => setLightbox(null)}>
                <div class="lightbox-content" onClick={(e) => e.stopPropagation()}>
                  <button class="lightbox-close" onClick={() => setLightbox(null)}>
                    ×
                  </button>
                  <img class="lightbox-image" src={`/media/gallery/${entry().slug}/${images()[lightbox()!]}`} alt="" />
                  <div class="lightbox-nav">
                    <Show when={lightbox()! > 0}>
                      <button class="shop-btn" onClick={() => setLightbox(lightbox()! - 1)}>
                        {'<'}
                      </button>
                    </Show>
                    <span>
                      {lightbox()! + 1} / {images().length}
                    </span>
                    <Show when={lightbox()! < images().length - 1}>
                      <button class="shop-btn" onClick={() => setLightbox(lightbox()! + 1)}>
                        {'>'}
                      </button>
                    </Show>
                  </div>
                </div>
              </div>
            </Show>
          </>
        )
      }}
    </Show>
  )
}
