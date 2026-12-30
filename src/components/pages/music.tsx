import { For, Show, createEffect, createMemo, createSignal } from 'solid-js'
import {
  compareReleasesByDateDesc,
  getMusicTag,
  getMusicTagLabel,
  getReleaseTags,
  groupMusicReleasesByTag,
  MUSIC_TAG_ORDER,
  releaseHasTagExact,
} from '@/lib/music'
import { getAllReleases, getCollectionManifest, reloadCollectionManifest, type MusicCollection } from '@/lib/releaseManifest'
import { cssUrl } from '@/lib/media'
import { renderSimpleMarkdown } from '@/lib/simpleMarkdown'
import { ReleasePlayer } from '@/components/player'
import { FlyingLogos } from '@/components/flying-logos'
import { UiSelect, type UiSelectOption } from '@/components/ui-select'
import { TagInput } from '@/components/tag-input'
import type { Lang, ReleaseEntry } from '@/types/content'
import type { PublicConfig } from '@/lib/api/config'

import { EmptyCube } from '@/components/empty-cube'
import { EmptyState } from '@/components/ui'

function ReleaseCover(props: { src?: string | null; alt: string }) {
  const [failed, setFailed] = createSignal(false)
  const [loaded, setLoaded] = createSignal(false)
  const available = () => Boolean(props.src) && !failed()

  return (
    <div
      class="progressive-cover release-cover"
      classList={{ 'release-cover-missing': !available() }}
      style={available() ? { 'background-image': cssUrl(props.src) } : undefined}
      aria-hidden={!available() ? 'true' : undefined}
    >
      <Show
        when={available()}
        fallback={
          <span class="release-cover-missing-art" aria-hidden="true">
            <span class="release-cover-missing-frame" />
            <span class="release-cover-missing-glitch" />
            <span class="release-cover-missing-log">
              <span>buffer underrun</span>
              <span>fragment missing</span>
              <span>sector 0x00</span>
            </span>
          </span>
        }
      >
        <img
          ref={(el) => {
            // Solid runs element refs before reactive props are applied, so the
            // <img> has no src yet and reports complete=true / naturalWidth=0.
            // Treating that as an error marked every cover as failed before it
            // ever requested the image. Only judge once a real src is present.
            if (!el.getAttribute('src') || !el.complete) return
            if (el.naturalWidth === 0) setFailed(true)
            else setLoaded(true)
          }}
          src={props.src ?? ''}
          alt={props.alt}
          loading="lazy"
          decoding="async"
          classList={{ loaded: loaded() }}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
        />
      </Show>
    </div>
  )
}

export function MusicPage(props: {
  lang: Lang
  navigate: (href: string, event?: MouseEvent) => void
  publicConfig?: PublicConfig | null
  collection?: MusicCollection
}) {
  const collection = () => props.collection ?? 'music'
  const collectionBase = () => (collection() === 'music' ? '/arts/music' : `/${collection()}`)
  const heading = () =>
    collection() === 'analogue'
      ? 'analogue'
      : collection() === 'exethyl'
        ? 'exethyl'
        : collection() === 'unreleases'
          ? 'unreleases'
          : 'music'
  const [musicSearch, setMusicSearch] = createSignal('')
  const [musicTagFilter, setMusicTagFilter] = createSignal<string[]>([])
  const [musicCategoryFilter, setMusicCategoryFilter] = createSignal('all')
  const [musicArtistFilter, setMusicArtistFilter] = createSignal('')

  const releases = createMemo(() => getCollectionManifest(collection()).getAll().slice().sort(compareReleasesByDateDesc))
  const musicCategories = createMemo(() => [...MUSIC_TAG_ORDER])

  createEffect(() => {
    const current = collection()
    reloadCollectionManifest(current).catch(() => {
      /* keep the bundled snapshot */
    })
  })

  const allTags = createMemo(() => {
    const set = new Set<string>()
    for (const r of releases()) {
      for (const t of getReleaseTags(r)) {
        set.add(t.toLowerCase())
      }
    }
    return [...set].sort()
  })

  const tagSuggestions = (query: string): string[] => {
    const q = query.toLowerCase().trim()
    const selected = new Set(musicTagFilter().map((t) => t.toLowerCase()))
    return allTags()
      .filter((t) => !selected.has(t) && (q ? t.includes(q) : true))
      .slice(0, 12)
  }

  // Releases are keyed by artist slug when available (matching the shop filter
  // and /api/artists) and fall back to the display name. A blank artist is
  // treated as D7TUN6 so the filter never offers a dead "empty" option.
  const artistValue = (r: ReleaseEntry): string =>
    r.artistSlug?.trim() || r.artist?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'd7tun6'
  const artistLabel = (r: ReleaseEntry): string => r.artist?.trim() || 'D7TUN6'

  const allArtists = createMemo(() => {
    const byValue = new Map<string, string>()
    for (const r of releases()) {
      const value = artistValue(r)
      if (!byValue.has(value)) byValue.set(value, artistLabel(r))
    }
    return [...byValue.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  })

  const categoryOptions = createMemo<UiSelectOption[]>(() => [
    { value: 'all', label: 'all' },
    ...musicCategories().map((c) => ({ value: c, label: getMusicTagLabel(c) })),
  ])

  const artistOptions = createMemo<UiSelectOption[]>(() => [
    { value: '', label: 'all artists' },
    ...allArtists().map(([value, label]) => ({ value, label })),
  ])

  const filteredReleaseGroups = createMemo(() => {
    const q = musicSearch().trim().toLowerCase()
    const selectedTags = musicTagFilter()
    const category = musicCategoryFilter()
    const artist = musicArtistFilter()
    return groupMusicReleasesByTag(releases())
      .map((group) => ({
        ...group,
        releases: group.releases.filter((r) => {
          if (category !== 'all' && getMusicTag(r) !== category) return false
          if (artist && artistValue(r) !== artist) return false
          if (selectedTags.length > 0 && !selectedTags.every((t) => releaseHasTagExact(r, t))) return false
          if (!q) return true
          return `${r.albumName} ${r.genre.en} ${r.genre.ru}`.toLowerCase().includes(q)
        }),
      }))
      .filter((g) => g.releases.length > 0)
  })

  const banners = createMemo(() => props.publicConfig?.banners?.['music'] ?? [])

  return (
    <div class="music-page-wrap">
      <Show when={collection() !== 'music'}>
        <a class="content-link-plain" href="/arts/music" onClick={(e) => props.navigate('/arts/music', e)}>
          back to main releases
        </a>
      </Show>
      <Show when={collection() === 'music'}>
        <FlyingLogos lang={props.lang} navigate={props.navigate} />
      </Show>
      <h1>{heading()}</h1>
      <Show when={banners().length > 0}>
        <div class="page-banners">
          <For each={banners()}>{(banner) => <div class="page-banner" innerHTML={banner.text} />}</For>
        </div>
      </Show>
      <div class="music-filters">
        <label class="form-field music-filter">
          <span class="form-label">{'search'}</span>
          <input class="form-input" value={musicSearch()} onInput={(e) => setMusicSearch(e.currentTarget.value)} />
        </label>
        <label class="form-field music-filter">
          <span class="form-label">{'category'}</span>
          <UiSelect
            modelValue={musicCategoryFilter()}
            options={categoryOptions()}
            onChange={(v) => setMusicCategoryFilter(v)}
            ariaLabel={'category'}
          />
        </label>
        <div class="form-field music-filter music-filter-wide">
          <TagInput
            label={'tags'}
            tags={musicTagFilter()}
            onTagsChange={setMusicTagFilter}
            suggestions={tagSuggestions}
            maxTags={10}
            placeholder={'choose tags...'}
          />
        </div>
        <Show when={allArtists().length > 0}>
          <label class="form-field music-filter">
            <span class="form-label">{'artist'}</span>
            <UiSelect
              modelValue={musicArtistFilter()}
              options={artistOptions()}
              onChange={(v) => setMusicArtistFilter(v)}
              ariaLabel={'artist'}
            />
          </label>
        </Show>
      </div>
      <Show
        when={filteredReleaseGroups().length > 0}
        fallback={
          <EmptyCube />
        }
      >
        <div class="music-sections">
          <For each={filteredReleaseGroups()}>
            {(group) => (
              <section class="music-section">
                <h2 class="music-section-title">
                  {getMusicTagLabel(group.tag)}
                  {group.releases.length > 1 ? 's' : ''}
                </h2>
                <div class="music-grid">
                  <For each={group.releases}>
                    {(item) => (
                      <a
                        href={`${collectionBase()}/${item.slug}`}
                        class="release-card"
                        onClick={(e) => props.navigate(`${collectionBase()}/${item.slug}`, e)}
                      >
                        <ReleaseCover src={item.coverPreviewUrl || item.coverUrl} alt={item.albumName} />
                        <span class="release-title">{item.albumName}</span>
                      </a>
                    )}
                  </For>
                </div>
              </section>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

export function MusicTagPage(props: {
  lang: Lang
  tag: string
  navigate: (href: string, event?: MouseEvent) => void
  musicBack: string
}) {
  const items = createMemo(() =>
    getAllReleases()
      .filter((r) => releaseHasTagExact(r, props.tag))
      .slice()
      .sort(compareReleasesByDateDesc),
  )

  return (
    <>
      <a
        class="content-link-plain"
        href={`/arts/music`}
        onClick={(e) => props.navigate(`/arts/music`, e)}
      >
        {props.musicBack}
      </a>
      <h1 class="music-tag-heading">#{props.tag}</h1>
      <Show
        when={items().length > 0}
        fallback={
          <EmptyState message={'No releases with this tag'} />
        }
      >
        <div class="music-grid">
          <For each={items()}>
            {(item) => (
              <a
                href={`/arts/music/${item.slug}`}
                class="release-card"
                onClick={(e) => props.navigate(`/arts/music/${item.slug}`, e)}
              >
                <ReleaseCover src={item.coverPreviewUrl || item.coverUrl} alt={item.albumName} />
                <span class="release-title">{item.albumName}</span>
              </a>
            )}
          </For>
        </div>
      </Show>
    </>
  )
}

export function ReleasePage(props: {
  lang: Lang
  slug: string
  navigate: (href: string, event?: MouseEvent) => void
  musicBack: string
  collection?: MusicCollection
}) {
  const collection = () => props.collection ?? 'music'
  const collectionBase = () => (collection() === 'music' ? '/arts/music' : `/${collection()}`)
  const release = createMemo(() => getCollectionManifest(collection()).getBySlug(props.slug))

  createEffect(() => {
    const current = collection()
    reloadCollectionManifest(current).catch(() => {
      /* keep the bundled snapshot */
    })
  })

  return (
    <Show
      when={release()}
      fallback={
        <p class="music-empty">
          {'Release not found.'}
          <br />
          <small>{props.slug}</small>
        </p>
      }
    >
      {(item) => {
        const notesMarkdown = createMemo(() => {
          const notesText = item().notes.trim()
          if (!notesText) {
            const title = 'Notes'
            const noNotes = 'Notes not found.'
            return `## ${title}\n\n${noNotes}`
          }
          return item().notes
        })
        return (
          <>
            <h1 class="sr-only">{item().albumName}</h1>
            <a
              class="content-link-plain"
              href={collectionBase()}
              onClick={(e) => props.navigate(collectionBase(), e)}
            >
              {props.musicBack}
            </a>
            <Show when={collection() !== 'music'}>
              <a class="content-link-plain" href="/arts/music" onClick={(e) => props.navigate('/arts/music', e)}>
                back to main releases
              </a>
            </Show>
            <ReleasePlayer
              lang={props.lang}
              release={item()}
              navigate={props.navigate}
              downloadBase={collection() === 'music' ? '/api/releases' : `/api/${collection()}/releases`}
              collection={collection()}
            />
            <article
              class="markdown-content"
              innerHTML={renderSimpleMarkdown(notesMarkdown(), { headingShift: -1, minHeadingLevel: 2 })}
            />
          </>
        )
      }}
    </Show>
  )
}
