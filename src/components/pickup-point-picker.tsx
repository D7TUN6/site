import { For, Show, createEffect, createMemo, createSignal, onCleanup } from 'solid-js'
import { getPublicConfig } from '@/lib/api/config'
import { searchPickupPoints, type PickupPoint } from '@/lib/api/shipping'
import { loadYandexMaps, type YMapsApi } from '@/lib/yandexMaps'
import { Alert, Button, Field, Input } from '@/components/ui'
import type { Lang } from '@/types/content'

import { toErrorMessage } from '@/lib/async-state'
type YmapsGeoResult = {
  geometry?: { getCoordinates?: () => number[] }
  properties?: { get?: (key: string) => string }
  getAddressLine?: () => string
}

export function PickupPointPicker(props: {
  lang: Lang
  provider: string
  city: string
  value: PickupPoint | null
  onChange: (value: PickupPoint | null) => void
}) {
  const [query, setQuery] = createSignal('')
  const [points, setPoints] = createSignal<PickupPoint[]>([])
  const [message, setMessage] = createSignal('')
  const [config, setConfig] = createSignal<{ yandexMapsApiKey: string | null } | null>(null)

  createEffect(() => {
    void getPublicConfig()
      .then((value) => setConfig({ yandexMapsApiKey: value.yandexMapsApiKey }))
      .catch(() => setConfig(null))
  })

  // Track the previous provider/city to avoid resetting on every render.
  let previousProvider: string | null = null
  let previousCity: string | null = null
  createEffect(() => {
    const provider = props.provider
    const city = props.city
    const providerChanged = previousProvider !== null && provider !== previousProvider
    const cityChanged = previousCity !== null && city !== previousCity
    previousProvider = provider
    previousCity = city
    if (providerChanged || cityChanged) {
      props.onChange(null)
      setPoints([])
      setMessage('')
    }
  })

  const canSearch = createMemo(() => Boolean(props.provider !== 'custom' && props.city.trim()))

  function fallbackLabel() {
    if (props.provider === 'cdek') return 'СДЭК пункт выдачи'
    if (props.provider === 'russian_post') return 'Почта России отделение'
    if (props.provider === 'ozon') return 'Ozon пункт выдачи'
    if (props.provider === 'avito') return 'Avito доставка пункт выдачи'
    return props.lang === 'ru' ? 'пункт выдачи' : 'pickup point'
  }

  function hashId(input: string) {
    let hash = 2166136261
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index)
      hash = Math.imul(hash, 16777619)
    }
    return `pt_${(hash >>> 0).toString(16)}`
  }

  async function searchViaYmaps(text: string) {
    const key = config()?.yandexMapsApiKey
    if (!key) throw new Error(props.lang === 'ru' ? 'Не задан ключ Яндекс.Карт' : 'Yandex Maps API key is missing')
    const ymaps = await loadYandexMaps(key, props.lang === 'ru' ? 'ru_RU' : 'en_US')
    const result = await Promise.resolve(ymaps.geocode?.(text, { results: 40 }))
    const geoObjects = (result as { geoObjects?: { toArray: () => unknown } } | undefined)?.geoObjects
    const items = typeof geoObjects?.toArray === 'function' ? geoObjects.toArray() : []
    return (items as YmapsGeoResult[])
      .map((object) => {
        const coords = object?.geometry?.getCoordinates?.()
        const lat = Array.isArray(coords) && Number.isFinite(coords[0]) ? Number(coords[0]) : null
        const lon = Array.isArray(coords) && Number.isFinite(coords[1]) ? Number(coords[1]) : null
        if (lat == null || lon == null) return null
        const nameRaw = object?.properties?.get?.('name') ?? object?.properties?.get?.('text') ?? ''
        const addressRaw = object?.getAddressLine?.() ?? object?.properties?.get?.('text') ?? ''
        const name = typeof nameRaw === 'string' ? nameRaw : String(nameRaw || '')
        const address = typeof addressRaw === 'string' ? addressRaw : String(addressRaw || '')
        const id = hashId(`${props.provider}:${name}:${address}:${lat}:${lon}`)
        return { id, provider: props.provider, name: name || text, address, lat, lon } as PickupPoint
      })
      .filter(Boolean) as PickupPoint[]
  }

  async function search() {
    if (!canSearch()) return
    const q = query().trim() || fallbackLabel()
    const text = props.city ? `${q}, ${props.city}` : q
    try {
      const result = await searchPickupPoints(props.provider, query().trim(), props.city)
      setPoints((result.points || []).filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon)))
      setMessage('')
    } catch (error) {
      try {
        const fallback = await searchViaYmaps(text)
        setPoints(fallback.filter((point) => Number.isFinite(point.lat) && Number.isFinite(point.lon)))
        setMessage('')
      } catch {
        console.warn('Yandex Maps geocode search failed')
        setPoints([])
        setMessage(toErrorMessage(error, 'Search failed'))
      }
    }
  }

  let mapEl: HTMLDivElement | undefined
  let map: InstanceType<YMapsApi['Map']> | null = null
  let ymapsRef: YMapsApi | null = null
  let marks: unknown[] = []

  function clearMarks() {
    for (const mark of marks) map?.geoObjects?.remove?.(mark)
    marks = []
  }

  createEffect(() => {
    const key = config()?.yandexMapsApiKey
    const lang = props.lang
    if (!key || !mapEl) return
    void loadYandexMaps(key, lang === 'ru' ? 'ru_RU' : 'en_US')
      .then((ymaps) => {
        ymapsRef = ymaps
        if (!map) map = new ymaps.Map(mapEl!, { center: [55.751244, 37.618423], zoom: 9, controls: ['zoomControl'] })
        setMessage('')
      })
      .catch(() =>
        setMessage(lang === 'ru' ? 'Карта не загрузилась (проверь ключ/csp)' : 'Map failed to load (check key/csp)'),
      )
  })

  createEffect(() => {
    const list = points()
    const onChange = props.onChange
    if (!map || !ymapsRef) return
    clearMarks()
    for (const point of list) {
      const mark = new ymapsRef.Placemark(
        [point.lat, point.lon],
        { balloonContent: `<b>${point.name}</b><br/>${point.address}` },
        { preset: 'islands#blueIcon' },
      )
      mark.events.add('click', () => onChange(point))
      map.geoObjects.add(mark)
      marks.push(mark)
    }
    const bounds = map.geoObjects.getBounds()
    if (bounds) map.setBounds(bounds, { checkZoomRange: true, zoomMargin: 24 })
  })

  onCleanup(() => {
    clearMarks()
    map?.destroy?.()
    map = null
  })

  return (
    <div class="pickup">
      <div class="checkout-grid">
        <Field label={props.lang === 'ru' ? 'поиск ПВЗ' : 'pickup search'}>
          <Input value={query()} onInput={(event) => setQuery(event.currentTarget.value)} />
        </Field>
        <div class="form-field">
          <Button disabled={!canSearch()} onClick={() => void search()}>
            {props.lang === 'ru' ? 'найти' : 'search'}
          </Button>
        </div>
      </div>
      <Show when={message()}>
        <Alert tone="error">{message()}</Alert>
      </Show>
      <div class="pickup-grid">
        <div class="pickup-list">
          <For each={points()}>
            {(point) => (
              <button
                type="button"
                class={`pickup-item ${props.value?.id === point.id ? 'is-active' : ''}`}
                aria-pressed={props.value?.id === point.id}
                onClick={() => props.onChange(point)}
              >
                <div class="pickup-name">{point.name}</div>
                <div class="pickup-address">{point.address}</div>
              </button>
            )}
          </For>
        </div>
        <div class="pickup-map">
          <div ref={mapEl} class="pickup-map-inner" />
        </div>
      </div>
    </div>
  )
}
