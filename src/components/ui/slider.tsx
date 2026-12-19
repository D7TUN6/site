import { createMemo } from 'solid-js'

type SliderProps = {
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  disabled?: boolean
  vertical?: boolean
  ariaLabel: string
  class?: string
  title?: string
}

function stepDecimals(step: number): number {
  const text = String(step)
  if (text.includes('e-')) return Number(text.split('e-')[1])
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

export function Slider(props: SliderProps) {
  let root!: HTMLDivElement
  let track!: HTMLSpanElement

  const min = () => props.min ?? 0
  const max = () => props.max ?? 1
  const step = () => props.step ?? 0.01

  const clampValue = (value: number) => {
    const lo = min()
    const hi = max()
    const st = step()
    const bounded = Math.min(hi, Math.max(lo, value))
    if (!Number.isFinite(st) || st <= 0) return bounded
    const snapped = Math.round((bounded - lo) / st) * st + lo
    return Math.min(hi, Math.max(lo, Number(snapped.toFixed(stepDecimals(st)))))
  }

  const percent = createMemo(() => {
    const lo = min()
    const hi = max()
    if (hi <= lo) return 0
    const ratio = ((props.value - lo) / (hi - lo)) * 100
    return Math.min(100, Math.max(0, ratio))
  })

  function updateFromPointer(clientX: number, clientY: number) {
    if (props.disabled) return
    const rect = track.getBoundingClientRect()
    const ratio = props.vertical
      ? (rect.height > 0 ? (rect.bottom - clientY) / rect.height : 0)
      : (rect.width > 0 ? (clientX - rect.left) / rect.width : 0)
    const clampedRatio = Math.min(1, Math.max(0, ratio))
    const next = clampValue(min() + clampedRatio * (max() - min()))
    if (next !== props.value) props.onChange(next)
  }

  function onPointerDown(event: PointerEvent) {
    if (props.disabled) return
    if (typeof event.button === 'number' && event.button !== 0) return
    event.preventDefault()
    root.focus({ preventScroll: true })
    try {
      root.setPointerCapture(event.pointerId)
    } catch {
      // pointer capture may be unavailable for synthetic events
    }
    updateFromPointer(event.clientX, event.clientY)
  }

  function onPointerMove(event: PointerEvent) {
    if (props.disabled) return
    if (!root.hasPointerCapture?.(event.pointerId)) return
    updateFromPointer(event.clientX, event.clientY)
  }

  function onPointerEnd(event: PointerEvent) {
    try {
      if (root.hasPointerCapture?.(event.pointerId)) root.releasePointerCapture(event.pointerId)
    } catch {
      // ignore release failures
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (props.disabled) return
    const st = step()
    const big = st * 10
    let next: number | null = null
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = props.value + (event.shiftKey ? big : st)
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = props.value - (event.shiftKey ? big : st)
        break
      case 'PageUp':
        next = props.value + big
        break
      case 'PageDown':
        next = props.value - big
        break
      case 'Home':
        next = min()
        break
      case 'End':
        next = max()
        break
      default:
        return
    }
    event.preventDefault()
    const clamped = clampValue(next)
    if (clamped !== props.value) props.onChange(clamped)
  }

  return (
    <div
      ref={root}
      class={`ui-slider${props.vertical ? ' ui-slider-vertical' : ''}${props.disabled ? ' is-disabled' : ''}${props.class ? ` ${props.class}` : ''}`}
      role="slider"
      tabIndex={props.disabled ? undefined : 0}
      aria-label={props.ariaLabel}
      aria-orientation={props.vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={min()}
      aria-valuemax={max()}
      aria-valuenow={props.value}
      aria-disabled={props.disabled ? 'true' : undefined}
      title={props.title}
      style={`--ui-slider-pct:${percent()}%`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <span ref={track} class="ui-slider-track">
        <span class="ui-slider-fill" />
        <span class="ui-slider-thumb" />
      </span>
    </div>
  )
}
