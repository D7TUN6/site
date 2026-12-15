import { For, Show, createMemo, createSignal } from 'solid-js'
import type { Accessor } from 'solid-js'
import type { Lang } from '@/types/content'
import type { AdminRelease } from '@/types/admin'
import { UiSelect, type UiSelectOption } from '@/components/ui-select'

import { localized } from '@/lib/localize'
import { EmptyState } from '@/components/ui'
import { toErrorMessage } from '@/lib/async-state'
export function AdminAnalyticsPanel(props: { lang: Lang; releases: Accessor<AdminRelease[]> }) {
  const trackName = (releaseSlug: string, index: number): string => {
    const release = props.releases().find((r) => r.slug === releaseSlug)
    if (!release || !release.tracks) return String(index)
    return release.tracks[index]?.title ?? String(index)
  }
  const [mediaType, setMediaType] = createSignal<'audio' | 'video'>('audio')
  const [tab, setTab] = createSignal<'plays' | 'likes'>('plays')
  const [range, setRange] = createSignal('all')
  const [slug, setSlug] = createSignal('')
  const [sortBy, setSortBy] = createSignal('created_at')
  const [sortOrder, setSortOrder] = createSignal<'asc' | 'desc'>('desc')
  const [search, setSearch] = createSignal('')
  const [data, setData] = createSignal<{ rows: unknown[]; summary: unknown[]; total: number } | null>(null)
  const [videoData, setVideoData] = createSignal<{
    rows: unknown[]
    summary: unknown[]
    likesSummary: unknown[]
    total: number
  } | null>(null)
  const [videoTab, setVideoTab] = createSignal<'views' | 'likes'>('views')
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string | null>(null)

  const RANGES = [
    { value: 'day', label: { en: 'Day', ru: 'День' } },
    { value: 'week', label: { en: 'Week', ru: 'Неделя' } },
    { value: 'month', label: { en: 'Month', ru: 'Месяц' } },
    { value: 'quarter', label: { en: 'Quarter', ru: 'Квартал' } },
    { value: 'year', label: { en: 'Year', ru: 'Год' } },
    { value: 'all', label: { en: 'All time', ru: 'Всё время' } },
  ]

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      if (mediaType() === 'audio') {
        const { getAnalyticsPlays, getAnalyticsLikes } = await import('@/lib/api/social')
        const params: Record<string, string | undefined> = {
          range: range() === 'all' ? undefined : range(),
          slug: slug() || undefined,
          search: search() || undefined,
          sortBy: sortBy(),
          sortOrder: sortOrder(),
        }
        const res = tab() === 'plays' ? await getAnalyticsPlays(params) : await getAnalyticsLikes(params)
        setData({ rows: res.rows, summary: res.summary ?? [], total: res.total })
        setVideoData(null)
      } else {
        const q = new URLSearchParams()
        if (range() !== 'all') q.set('range', range())
        if (slug()) q.set('slug', slug())
        if (search()) q.set('search', search())
        q.set('offset', '0')
        q.set('limit', '500')
        const res = await fetch(`/api/social/analytics/video-views?${q.toString()}`, { credentials: 'include' })
        if (!res.ok) throw new Error('Failed to load video analytics')
        const json = await res.json()
        setVideoData({ rows: json.rows, summary: json.summary, likesSummary: json.likesSummary, total: json.total })
        setData(null)
      }
    } catch (err) {
      setError(toErrorMessage(err, 'Failed to load analytics'))
    }
    setLoading(false)
  }

  const handleSearch = () => {
    fetchData()
  }

  const releaseOptions = createMemo<UiSelectOption[]>(() => [
    { value: '', label: localized(props.lang, 'All', 'Все') },
    ...props.releases().map((r) => ({ value: r.slug, label: r.albumName })),
  ])

  const sortOptions = createMemo<UiSelectOption[]>(() => {
    const base = [
      { value: 'created_at', label: localized(props.lang, 'By date', 'По дате') },
      { value: 'release_slug', label: localized(props.lang, 'By release', 'По релизу') },
    ]
    if (tab() === 'plays') {
      base.push(
        { value: 'track_index', label: localized(props.lang, 'By track', 'По треку') },
        { value: 'category', label: localized(props.lang, 'By category', 'По категории') },
      )
    }
    if (tab() === 'likes') {
      base.push({ value: 'target_type', label: localized(props.lang, 'By type', 'По типу') })
    }
    return base
  })

  return (
    <section class="admin-orders">
      <div class="auth-actions admin-mb-12">
        <button
          type="button"
          class={`shop-btn ${mediaType() === 'audio' ? 'is-active' : 'shop-btn-secondary'}`}
          onClick={() => {
            setMediaType('audio')
            setTimeout(fetchData, 0)
          }}
        >
          {localized(props.lang, 'Audio', 'Аудио')}
        </button>
        <button
          type="button"
          class={`shop-btn ${mediaType() === 'video' ? 'is-active' : 'shop-btn-secondary'}`}
          onClick={() => {
            setMediaType('video')
            setTimeout(fetchData, 0)
          }}
        >
          {localized(props.lang, 'Video', 'Видео')}
        </button>
      </div>
      <Show when={mediaType() === 'audio'}>
        <div class="auth-actions admin-mb-12">
          <button
            type="button"
            class={`shop-btn ${tab() === 'plays' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              setTab('plays')
              setTimeout(fetchData, 0)
            }}
          >
            {localized(props.lang, 'Plays', 'Прослушивания')}
          </button>
          <button
            type="button"
            class={`shop-btn ${tab() === 'likes' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              setTab('likes')
              setTimeout(fetchData, 0)
            }}
          >
            {localized(props.lang, 'Likes', 'Лайки')}
          </button>
        </div>
      </Show>
      <Show when={mediaType() === 'video'}>
        <div class="auth-actions admin-mb-12">
          <button
            type="button"
            class={`shop-btn ${videoTab() === 'views' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              setVideoTab('views')
              setTimeout(fetchData, 0)
            }}
          >
            {localized(props.lang, 'Views', 'Просмотры')}
          </button>
          <button
            type="button"
            class={`shop-btn ${videoTab() === 'likes' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              setVideoTab('likes')
              setTimeout(fetchData, 0)
            }}
          >
            {localized(props.lang, 'Likes', 'Лайки')}
          </button>
        </div>
      </Show>

      <div class="auth-actions auth-actions admin-filters">
        <For each={RANGES}>
          {(r) => (
            <button
              type="button"
              class={`shop-btn ${range() === r.value ? 'is-active' : 'shop-btn-secondary'}`}
              onClick={() => {
                setRange(r.value)
                setTimeout(fetchData, 0)
              }}
            >
              {localized(props.lang, r.label.en, r.label.ru)}
            </button>
          )}
        </For>
      </div>

      <div class="auth-actions auth-actions admin-filters">
        <label class="form-field admin-field-flex">
          <span class="form-label">
            {mediaType() === 'video'
              ? localized(props.lang, 'Video', 'Видео')
              : localized(props.lang, 'Release', 'Релиз')}
          </span>
          <UiSelect
            modelValue={slug()}
            options={releaseOptions()}
            onChange={(v) => {
              setSlug(v)
              setTimeout(fetchData, 0)
            }}
          />
        </label>
        <label class="form-field admin-field-flex">
          <span class="form-label">{localized(props.lang, 'Sort by', 'Сортировка')}</span>
          <UiSelect
            modelValue={sortBy()}
            options={sortOptions()}
            onChange={(v) => {
              setSortBy(v)
              setTimeout(fetchData, 0)
            }}
          />
        </label>
        <label class="form-field admin-field-narrow">
          <span class="form-label">{localized(props.lang, 'Order', 'Порядок')}</span>
          <button
            type="button"
            class={`shop-btn ${sortOrder() === 'desc' ? 'is-active' : 'shop-btn-secondary'}`}
            onClick={() => {
              setSortOrder((v) => (v === 'desc' ? 'asc' : 'desc'))
              setTimeout(fetchData, 0)
            }}
          >
            {sortOrder() === 'desc' ? '↓' : '↑'}
          </button>
        </label>
        <label class="form-field admin-field-wide">
          <span class="form-label">{localized(props.lang, 'Search', 'Поиск')}</span>
          <input
            class="form-input"
            value={search()}
            onInput={(e) => setSearch(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') fetchData()
            }}
            placeholder={localized(props.lang, 'search by slug...', 'поиск по slug...')}
          />
        </label>
        <div class="admin-align-end">
          <button class="shop-btn" onClick={handleSearch}>
            {localized(props.lang, 'Search', 'Найти')}
          </button>
        </div>
      </div>

      <Show when={loading()}>
        <div class="release-download-spinner admin-spinner" />
      </Show>

      <Show when={error()}>
        <p class="checkout-hint admin-error-text">{error()}</p>
      </Show>

      <Show when={mediaType() === 'audio' && data() && !loading()}>
        <p class="admin-table-meta">
          {localized(props.lang, 'Total entries', 'Всего записей')}: {data()!.total}
        </p>

        <Show when={data()!.summary.length > 0}>
          <h3 class="admin-table-title">{localized(props.lang, 'By release', 'По релизам')}</h3>
          <div class="admin-table-scroll">
            <table class="admin-table">
              <thead>
                <tr class="admin-row">
                  <th class="admin-cell admin-cell--head admin-cell--left">
                    {localized(props.lang, 'Release', 'Релиз')}
                  </th>
                  {tab() === 'plays' && (
                    <>
                      <th class="admin-cell admin-cell--head admin-cell--right">
                        {localized(props.lang, 'Total', 'Всего')}
                      </th>
                      <th class="admin-cell admin-cell--head admin-cell--right">Full</th>
                      <th class="admin-cell admin-cell--head admin-cell--right">Partial</th>
                      <th class="admin-cell admin-cell--head admin-cell--right">Skip</th>
                      <th class="admin-cell admin-cell--head admin-cell--right">
                        {localized(props.lang, 'Tracks', 'Треков')}
                      </th>
                    </>
                  )}
                  {tab() === 'likes' && (
                    <>
                      <th class="admin-cell admin-cell--head admin-cell--right">
                        {localized(props.lang, 'Total', 'Всего')}
                      </th>
                      <th class="admin-cell admin-cell--head admin-cell--right">
                        {localized(props.lang, 'Album', 'Альбом')}
                      </th>
                      <th class="admin-cell admin-cell--head admin-cell--right">
                        {localized(props.lang, 'Tracks', 'Треки')}
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                <For each={data()!.summary as Record<string, unknown>[]}>
                  {(row: Record<string, unknown>) => (
                    <tr class="admin-row admin-row--weak">
                      <td class="admin-cell admin-cell--bold">{String(row.release_slug || row.target_slug)}</td>
                      {tab() === 'plays' && (
                        <>
                          <td class="admin-cell admin-cell--right">{String(row.total_plays)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.full_plays)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.partial_plays)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.skip_plays)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.tracks_played)}</td>
                        </>
                      )}
                      {tab() === 'likes' && (
                        <>
                          <td class="admin-cell admin-cell--right">{String(row.total_likes)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.album_likes)}</td>
                          <td class="admin-cell admin-cell--right">{String(row.track_likes)}</td>
                        </>
                      )}
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>

        <Show when={data()!.rows.length > 0}>
          <h3 class="admin-table-title">{localized(props.lang, 'Details', 'Подробно')}</h3>
          <div class="admin-table-scroll admin-table-scroll--tall">
            <table class="admin-table admin-table--compact">
              <thead class="admin-thead-sticky">
                <tr class="admin-row">
                  {tab() === 'plays' && (
                    <>
                      <th class="admin-cell admin-cell--compact admin-cell--left">ID</th>
                      <th class="admin-cell admin-cell--compact admin-cell--left">
                        {localized(props.lang, 'Release', 'Релиз')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--right">
                        {localized(props.lang, 'Track', 'Трек')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--left">
                        {localized(props.lang, 'Category', 'Категория')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--right">
                        {localized(props.lang, 'Date', 'Дата')}
                      </th>
                    </>
                  )}
                  {tab() === 'likes' && (
                    <>
                      <th class="admin-cell admin-cell--compact admin-cell--left">ID</th>
                      <th class="admin-cell admin-cell--compact admin-cell--left">
                        {localized(props.lang, 'Release', 'Релиз')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--left">
                        {localized(props.lang, 'Type', 'Тип')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--right">
                        {localized(props.lang, 'Track', 'Трек')}
                      </th>
                      <th class="admin-cell admin-cell--compact admin-cell--right">
                        {localized(props.lang, 'Date', 'Дата')}
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                <For each={data()!.rows as Record<string, unknown>[]}>
                  {(row: Record<string, unknown>) => (
                    <tr class="admin-row admin-row--weak">
                      {tab() === 'plays' && (
                        <>
                          <td class="admin-cell admin-cell--compact">{String(row.id)}</td>
                          <td class="admin-cell admin-cell--compact admin-cell--bold">{String(row.release_slug)}</td>
                          <td class="admin-cell admin-cell--compact admin-cell--right">
                            {trackName(String(row.release_slug), Number(row.track_index))}
                          </td>
                          <td class="admin-cell admin-cell--compact">{String(row.category)}</td>
                          <td class="admin-cell admin-cell--compact admin-cell--right admin-cell--nowrap">
                            {new Date(Number(row.created_at)).toLocaleDateString()}
                          </td>
                        </>
                      )}
                      {tab() === 'likes' && (
                        <>
                          <td class="admin-cell admin-cell--compact">{String(row.id)}</td>
                          <td class="admin-cell admin-cell--compact admin-cell--bold">{String(row.target_slug)}</td>
                          <td class="admin-cell admin-cell--compact">{String(row.target_type)}</td>
                          <td class="admin-cell admin-cell--compact admin-cell--right">
                            {row.track_index != null
                              ? trackName(String(row.target_slug), Number(row.track_index))
                              : '--'}
                          </td>
                          <td class="admin-cell admin-cell--compact admin-cell--right admin-cell--nowrap">
                            {new Date(Number(row.created_at)).toLocaleDateString()}
                          </td>
                        </>
                      )}
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>

        <Show when={data()!.rows.length === 0 && data()!.summary.length === 0}>
          <EmptyState message={localized(props.lang, 'No data', 'Нет данных')} />
        </Show>
      </Show>

      <Show when={mediaType() === 'video' && videoData() && !loading()}>
        <p class="admin-table-meta">
          {localized(props.lang, 'Total entries', 'Всего записей')}: {videoData()!.total}
        </p>
        <Show when={videoTab() === 'views' && videoData()!.summary.length > 0}>
          <h3 class="admin-table-title">{localized(props.lang, 'By video', 'По видео')}</h3>
          <div class="admin-table-scroll">
            <table class="admin-table">
              <thead>
                <tr class="admin-row">
                  <th class="admin-cell admin-cell--head admin-cell--left">
                    {localized(props.lang, 'Video', 'Видео')}
                  </th>
                  <th class="admin-cell admin-cell--head admin-cell--right">
                    {localized(props.lang, 'Views', 'Просмотры')}
                  </th>
                  <th class="admin-cell admin-cell--head admin-cell--right">
                    {localized(props.lang, 'Completed', 'Завершено')}
                  </th>
                  <th class="admin-cell admin-cell--head admin-cell--right">
                    {localized(props.lang, 'Avg dur', 'Сред. длит.')}
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={videoData()!.summary as Record<string, unknown>[]}>
                  {(row: Record<string, unknown>) => (
                    <tr class="admin-row admin-row--weak">
                      <td class="admin-cell admin-cell--bold">{String(row.video_slug)}</td>
                      <td class="admin-cell admin-cell--right">{String(row.total_views)}</td>
                      <td class="admin-cell admin-cell--right">{String(row.completed_views)}</td>
                      <td class="admin-cell admin-cell--right">{Number(row.avg_duration).toFixed(1)}s</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
        <Show when={videoTab() === 'likes' && videoData()!.likesSummary.length > 0}>
          <h3 class="admin-table-title">{localized(props.lang, 'Likes by video', 'Лайки по видео')}</h3>
          <div class="admin-table-scroll">
            <table class="admin-table">
              <thead>
                <tr class="admin-row">
                  <th class="admin-cell admin-cell--head admin-cell--left">
                    {localized(props.lang, 'Video', 'Видео')}
                  </th>
                  <th class="admin-cell admin-cell--head admin-cell--right">
                    {localized(props.lang, 'Likes', 'Лайки')}
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={videoData()!.likesSummary as Record<string, unknown>[]}>
                  {(row: Record<string, unknown>) => (
                    <tr class="admin-row admin-row--weak">
                      <td class="admin-cell admin-cell--bold">{String(row.target_slug)}</td>
                      <td class="admin-cell admin-cell--right">{String(row.total_likes)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
        <Show when={videoData()!.rows.length > 0 && videoTab() === 'views'}>
          <h3 class="admin-table-title">{localized(props.lang, 'Details', 'Подробно')}</h3>
          <div class="admin-table-scroll admin-table-scroll--tall">
            <table class="admin-table admin-table--compact">
              <thead class="admin-thead-sticky">
                <tr class="admin-row">
                  <th class="admin-cell admin-cell--compact admin-cell--left">ID</th>
                  <th class="admin-cell admin-cell--compact admin-cell--left">
                    {localized(props.lang, 'Video', 'Видео')}
                  </th>
                  <th class="admin-cell admin-cell--compact admin-cell--right">
                    {localized(props.lang, 'Duration', 'Длит.')}
                  </th>
                  <th class="admin-cell admin-cell--compact admin-cell--left">
                    {localized(props.lang, 'Completed', 'Завершено')}
                  </th>
                  <th class="admin-cell admin-cell--compact admin-cell--right">
                    {localized(props.lang, 'Date', 'Дата')}
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={videoData()!.rows as Record<string, unknown>[]}>
                  {(row: Record<string, unknown>) => (
                    <tr class="admin-row admin-row--weak">
                      <td class="admin-cell admin-cell--compact">{String(row.id)}</td>
                      <td class="admin-cell admin-cell--compact admin-cell--bold">{String(row.video_slug)}</td>
                      <td class="admin-cell admin-cell--compact admin-cell--right">
                        {Number(row.duration_watched).toFixed(1)}s
                      </td>
                      <td class="admin-cell admin-cell--compact">{Number(row.completed) ? '✓' : '--'}</td>
                      <td class="admin-cell admin-cell--compact admin-cell--right admin-cell--nowrap">
                        {new Date(Number(row.created_at)).toLocaleDateString()}
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
        <Show
          when={
            videoData()!.rows.length === 0 &&
            videoData()!.summary.length === 0 &&
            videoData()!.likesSummary.length === 0
          }
        >
          <EmptyState message={localized(props.lang, 'No data', 'Нет данных')} />
        </Show>
      </Show>
    </section>
  )
}
