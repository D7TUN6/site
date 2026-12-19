import { For, Show, createMemo, createResource, createSignal, untrack } from 'solid-js'
import type { Lang } from '@/types/content'
import {
  getAdminRadio,
  updateAdminRadioSchedule,
  rebuildAdminRadio,
  createAdminRadioJingle,
  updateAdminRadioJingle,
  regenerateAdminRadioJingle,
  deleteAdminRadioJingle,
  startAdminRadioAnalysis,
  type AdminRadioJingle,
} from '@/lib/api/admin-radio'
import { UiSelect } from '@/components/ui-select'
import type { UiSelectOption } from '@/components/ui-select'
import { localized } from '@/lib/localize'
import { toErrorMessage } from '@/lib/async-state'

const VARIANT_OPTIONS: UiSelectOption[] = [
  { value: 'cassette', label: 'cassette' },
  { value: 'radio', label: 'radio' },
  { value: 'vocoder', label: 'vocoder' },
  { value: 'clean', label: 'clean' },
]

function fmtDate(value: number | null | undefined) {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleString()
  } catch {
    return '—'
  }
}

function JingleRow(props: {
  lang: Lang
  jingle: AdminRadioJingle
  busy: boolean
  onSave: (id: number, input: { text: string; variant: string; enabled: boolean }) => Promise<void>
  onRegenerate: (id: number) => Promise<void>
  onDelete: (id: number) => Promise<void>
}) {
  const [text, setText] = createSignal(untrack(() => props.jingle.text))
  const [variant, setVariant] = createSignal(untrack(() => props.jingle.variant))
  const [enabled, setEnabled] = createSignal(untrack(() => props.jingle.enabled))
  const dirty = () =>
    text().trim() !== props.jingle.text ||
    variant() !== props.jingle.variant ||
    enabled() !== props.jingle.enabled

  return (
    <div class="admin-jingle-row">
      <div class="admin-jingle-head">
        <code class="admin-jingle-slug">{props.jingle.slug}</code>
        <span class="admin-jingle-file">{props.jingle.fileName}</span>
      </div>
      <textarea
        class="form-textarea"
        rows="2"
        value={text()}
        aria-label={localized(props.lang, 'jingle text', 'текст джингла')}
        onInput={(e) => setText(e.currentTarget.value)}
      />
      <div class="admin-jingle-controls">
        <label class="form-field">
          <span class="form-label">{localized(props.lang, 'voice', 'голос')}</span>
          <UiSelect
            modelValue={variant()}
            options={VARIANT_OPTIONS}
            ariaLabel="Jingle voice"
            onChange={(v) => setVariant(v)}
          />
        </label>
        <button
          class={`shop-btn ${enabled() ? 'is-active' : 'shop-btn-secondary'}`}
          onClick={() => setEnabled(!enabled())}
        >
          {enabled() ? localized(props.lang, 'enabled', 'включён') : localized(props.lang, 'disabled', 'выключен')}
        </button>
      </div>
      <div class="auth-actions admin-jingle-actions">
        <button
          class="shop-btn"
          disabled={!dirty() || props.busy || !text().trim()}
          onClick={() => props.onSave(props.jingle.id, { text: text().trim(), variant: variant(), enabled: enabled() })}
        >
          {localized(props.lang, 'save', 'сохранить')}
        </button>
        <button
          class="shop-btn shop-btn-secondary"
          disabled={props.busy}
          onClick={() => props.onRegenerate(props.jingle.id)}
        >
          {localized(props.lang, 'regenerate', 'перегенерировать')}
        </button>
        <button class="shop-btn shop-btn-danger" disabled={props.busy} onClick={() => props.onDelete(props.jingle.id)}>
          {localized(props.lang, 'delete', 'удалить')}
        </button>
      </div>
    </div>
  )
}

export function AdminRadioPanel(props: { lang: Lang }) {
  const [data, { refetch }] = createResource(getAdminRadio)
  const [scheduleStr, setScheduleStr] = createSignal('')
  const [scheduleDirty, setScheduleDirty] = createSignal(false)
  const [errorMsg, setErrorMsg] = createSignal<string | null>(null)
  const [busy, setBusy] = createSignal(false)
  const [newText, setNewText] = createSignal('')
  const [newVariant, setNewVariant] = createSignal('cassette')
  const [statusMsg, setStatusMsg] = createSignal<string | null>(null)

  const scheduleText = createMemo(() => {
    const d = data()
    if (!d) return ''
    if (scheduleDirty()) return scheduleStr()
    return d.schedule.map((s) => `${s.day}|${s.start}|${s.end}|${s.label}`).join('\n')
  })

  const run = async (fn: () => Promise<unknown>, failLabel: string) => {
    setBusy(true)
    setStatusMsg(null)
    try {
      await fn()
      await refetch()
    } catch (err) {
      setErrorMsg(toErrorMessage(err, failLabel))
    } finally {
      setBusy(false)
    }
  }

  const handleSaveSchedule = async () => {
    const lines = scheduleStr()
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
    const schedule = lines.map((line) => {
      const [day, start, end, ...labelParts] = line.split('|')
      return { day: day || '', start: start || '', end: end || '', label: labelParts.join('|') || '' }
    })
    if (schedule.length === 0) return
    await run(async () => {
      await updateAdminRadioSchedule(schedule)
      setScheduleDirty(false)
    }, 'Save failed')
  }

  const handleRebuild = () => {
    const lang = untrack(() => props.lang)
    return run(async () => {
      const result = await rebuildAdminRadio()
      setStatusMsg(
        localized(
          lang,
          `Rebuilt: ${result.heavy} heavy, ${result.deep} deep, ${result.night} night, ${result.jingles} idents.`,
          `Пересобрано: ${result.heavy} тяжёлых, ${result.deep} глубоких, ${result.night} ночных, ${result.jingles} джинглов.`,
        ),
      )
    }, 'Rebuild failed')
  }

  const handleCreate = () => {
    const text = newText().trim()
    if (!text) return
    const variant = newVariant()
    return run(async () => {
      await createAdminRadioJingle({ text, variant })
      setNewText('')
    }, 'Create failed')
  }

  const handleSaveJingle = (id: number, input: { text: string; variant: string; enabled: boolean }) =>
    run(() => updateAdminRadioJingle(id, input), 'Save failed')

  const handleRegenerateJingle = (id: number) => run(() => regenerateAdminRadioJingle(id), 'Regenerate failed')

  const handleDeleteJingle = (id: number) => run(() => deleteAdminRadioJingle(id), 'Delete failed')

  const handleAnalyze = () => {
    const lang = untrack(() => props.lang)
    return run(async () => {
      const res = await startAdminRadioAnalysis()
      setStatusMsg(
        localized(
          lang,
          res.analyze.running ? 'Analysis started in the background.' : 'Analysis already running.',
          res.analyze.running ? 'Анализ запущен в фоне.' : 'Анализ уже выполняется.',
        ),
      )
    }, 'Analyze failed')
  }

  return (
    <section class="admin-orders">
      <Show when={errorMsg()}>
        <div
          class="confirm-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={localized(props.lang, 'Error', 'Ошибка')}
          onClick={() => setErrorMsg(null)}
        >
          <div class="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <p class="confirm-text" role="alert">
              {errorMsg()}
            </p>
            <div class="confirm-actions">
              <button class="shop-btn" onClick={() => setErrorMsg(null)}>
                {localized(props.lang, 'ok', 'ок')}
              </button>
            </div>
          </div>
        </div>
      </Show>

      <Show when={statusMsg()}>
        <p class="admin-radio-status" role="status">
          {statusMsg()}
        </p>
      </Show>

      <Show when={data()}>
        {(d) => (
          <>
            <div class="admin-radio-overview">
              <span>
                {localized(props.lang, 'heavy', 'тяжёлые')}: {d().buckets.heavy}
              </span>
              <span>
                {localized(props.lang, 'deep', 'глубокие')}: {d().buckets.deep}
              </span>
              <span>
                {localized(props.lang, 'night', 'ночные')}: {d().buckets.night}
              </span>
              <span>
                {localized(props.lang, 'rejected', 'отклонены')}: {d().buckets.rejected}
              </span>
              <span>
                {localized(props.lang, 'analysed', 'проанализировано')}: {d().analysis.analysed}
              </span>
            </div>
            <p class="checkout-hint">
              {localized(props.lang, 'analysis generated', 'анализ создан')}:{' '}
              {d().analysis.generatedAt
                ? new Date(d().analysis.generatedAt as string).toLocaleString()
                : '—'}
            </p>

            <div class="auth-actions">
              <button class="shop-btn shop-btn-secondary" onClick={handleRebuild} disabled={busy()}>
                {localized(props.lang, 'rebuild playlists', 'пересобрать плейлисты')}
              </button>
              <button class="shop-btn shop-btn-secondary" onClick={handleAnalyze} disabled={busy() || d().analyze.running}>
                {d().analyze.running
                  ? localized(props.lang, 'analysing…', 'анализ…')
                  : localized(props.lang, 'analyze catalog', 'анализировать каталог')}
              </button>
            </div>
          </>
        )}
      </Show>

      <div class="auth-form">
        <h3>{localized(props.lang, 'station idents', 'джинглы станции')}</h3>
        <p class="checkout-hint">
          {localized(
            props.lang,
            'Rendered with the C64 SAM speech synthesizer. Editing a text or pressing regenerate re-renders the WAV and refreshes the on-air playlist.',
            'Озвучиваются синтезатором речи C64 SAM. Изменение текста или перегенерация создаёт WAV заново и обновляет эфирный плейлист.',
          )}
        </p>
        <For each={data()?.jingles || []}>
          {(jingle) => (
            <JingleRow
              lang={props.lang}
              jingle={jingle}
              busy={busy()}
              onSave={handleSaveJingle}
              onRegenerate={handleRegenerateJingle}
              onDelete={handleDeleteJingle}
            />
          )}
        </For>

        <div class="admin-jingle-row admin-jingle-new">
          <h4>{localized(props.lang, 'new ident', 'новый джингл')}</h4>
          <textarea
            class="form-textarea"
            rows="2"
            value={newText()}
            placeholder={localized(props.lang, 'station ident text', 'текст джингла')}
            onInput={(e) => setNewText(e.currentTarget.value)}
          />
          <div class="admin-jingle-controls">
            <label class="form-field">
              <span class="form-label">{localized(props.lang, 'voice', 'голос')}</span>
              <UiSelect
                modelValue={newVariant()}
                options={VARIANT_OPTIONS}
                ariaLabel="New jingle voice"
                onChange={(v) => setNewVariant(v)}
              />
            </label>
          </div>
          <div class="auth-actions">
            <button class="shop-btn" onClick={() => void handleCreate()} disabled={busy() || !newText().trim()}>
              {localized(props.lang, 'add ident', 'добавить джингл')}
            </button>
          </div>
        </div>
      </div>

      <div class="auth-form">
        <h3>{localized(props.lang, 'schedule', 'расписание')}</h3>
        <p class="checkout-hint">
          {localized(
            props.lang,
            'Format: day|start|end|label (one line = one slot)',
            'Формат: день|начало|конец|метка (одна строка = один слот)',
          )}
        </p>
        <textarea
          class="form-textarea"
          rows="6"
          value={scheduleText()}
          onInput={(e) => {
            setScheduleStr(e.currentTarget.value)
            setScheduleDirty(true)
          }}
        />
        <div class="auth-actions">
          <button class="shop-btn" onClick={handleSaveSchedule} disabled={busy() || !scheduleStr().trim()}>
            {localized(props.lang, 'save', 'сохранить')}
          </button>
        </div>
      </div>

      <Show when={data()?.stats?.length}>
        <div class="auth-form">
          <h3>{localized(props.lang, 'top tracks', 'топ треков')}</h3>
          <p class="checkout-hint">
            {localized(
              props.lang,
              'Likes boost a track in the generated rotation; play counts show what the air actually used.',
              'Лайки усиливают трек в ротации; счётчик прослушиваний показывает, что реально звучало.',
            )}
          </p>
          <table class="admin-radio-stats">
            <thead>
              <tr>
                <th>{localized(props.lang, 'track', 'трек')}</th>
                <th>{localized(props.lang, 'plays', 'эфиры')}</th>
                <th>{localized(props.lang, 'likes', 'лайки')}</th>
                <th>{localized(props.lang, 'last played', 'последний эфир')}</th>
              </tr>
            </thead>
            <tbody>
              <For each={data()!.stats}>
                {(stat) => (
                  <tr>
                    <td>
                      {stat.title}
                      <Show when={stat.album}>
                        <span class="admin-radio-stat-album"> · {stat.album}</span>
                      </Show>
                    </td>
                    <td>{stat.plays}</td>
                    <td>{stat.likes}</td>
                    <td>{fmtDate(stat.lastPlayedAt)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </section>
  )
}
