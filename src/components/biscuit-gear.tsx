import { createEffect, onCleanup, onMount } from 'solid-js'
import svgMarkup from '../assets/oto-biscuit.svg?raw'

type BiscuitProps = {
  drive: number
  naked: number
  dressed: number
  q: number
  clock: number
  freq: number
  bypassOn: boolean
  brainOn: boolean
  filter: string
  bits: number
  invert: number
  onDrive: (v: number) => void
  onNaked: (v: number) => void
  onDressed: (v: number) => void
  onQ: (v: number) => void
  onClock: (v: number) => void
  onFreq: (v: number) => void
  onToggleBypass: () => void
  onBrainToggle: () => void
  onFilterCycle: () => void
  onStepCycle: (bit: number) => void
}

const STEP_LABELS = ['TAP', '-/F1', '+/F2', 'F3', 'WAVE', 'DELAY', 'PITCH', 'STEP']
const STEP_ON_FILL = [
  'url(#pad-warm-white)',
  'url(#pad-warm-white)',
  'url(#pad-warm-white)',
  'url(#pad-red-orange)',
  'url(#pad-warm-white)',
  'url(#pad-red-orange)',
  'url(#pad-grey-off)',
  'url(#pad-warm-white)',
]
const STEP_ON_FILTER = [
  'url(#led-bloom-white)',
  'url(#led-bloom-white)',
  'url(#led-bloom-white)',
  'url(#led-bloom-red)',
  'url(#led-bloom-white)',
  'url(#led-bloom-red)',
  '',
  'url(#led-bloom-white)',
]
const OFF_FILL = 'url(#pad-grey-off)'

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

export function BiscuitGear(props: BiscuitProps) {
  let root!: HTMLDivElement
  const cleanups: Array<() => void> = []

  const listen = (el: Element, type: string, fn: (ev: Event) => void) => {
    el.addEventListener(type, fn)
    cleanups.push(() => el.removeEventListener(type, fn))
  }

  const activateWithKeys = (el: Element, fn: () => void) => {
    listen(el, 'keydown', (ev) => {
      const key = (ev as KeyboardEvent).key
      if (key === 'Enter' || key === ' ') {
        ev.preventDefault()
        fn()
      }
    })
  }

  const wireKnob = (id: string, get: () => number, set: (v: number) => void) => {
    const knob = root.querySelector(`#${id}`)
    if (!knob) return
    let dragStartY = 0
    let dragStartValue = 0
    listen(knob, 'pointerdown', ((ev: PointerEvent) => {
      dragStartY = ev.clientY
      dragStartValue = get()
      knob.classList.add('is-dragging')
      knob.setPointerCapture(ev.pointerId)
    }) as EventListener)
    listen(knob, 'pointermove', ((ev: PointerEvent) => {
      if (!knob.classList.contains('is-dragging')) return
      set(clamp01(dragStartValue + (dragStartY - ev.clientY) / 160))
    }) as EventListener)
    const endDrag = () => knob.classList.remove('is-dragging')
    listen(knob, 'pointerup', endDrag as EventListener)
    listen(knob, 'pointercancel', endDrag as EventListener)
    listen(knob, 'wheel', ((ev: WheelEvent) => {
      ev.preventDefault()
      const delta = ev.deltaY < 0 ? 0.02 : -0.02
      set(clamp01(get() + delta))
    }) as EventListener)
    listen(knob, 'keydown', ((ev: KeyboardEvent) => {
      const step = ev.shiftKey ? 0.1 : 0.01
      if (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') {
        ev.preventDefault()
        set(clamp01(get() + step))
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowLeft') {
        ev.preventDefault()
        set(clamp01(get() - step))
      } else if (ev.key === 'Home') {
        ev.preventDefault()
        set(0)
      } else if (ev.key === 'End') {
        ev.preventDefault()
        set(1)
      }
    }) as EventListener)
  }

  const setPad = (btn: Element | null, on: boolean, onFill: string, onFilter: string) => {
    if (!btn) return
    const face = btn.querySelectorAll('circle')[1]
    if (!face) return
    face.setAttribute('fill', on ? onFill : OFF_FILL)
    if (on && onFilter) face.setAttribute('filter', onFilter)
    else face.removeAttribute('filter')
  }

  onMount(() => {
    root.innerHTML = svgMarkup
    wireKnob('dc-knob-drive', () => props.drive, props.onDrive)
    wireKnob('dc-knob-naked', () => props.naked, props.onNaked)
    wireKnob('dc-knob-dressed', () => props.dressed, props.onDressed)
    wireKnob('dc-knob-q', () => props.q, props.onQ)
    wireKnob('dc-knob-clock', () => props.clock, props.onClock)
    wireKnob('dc-knob-freq', () => props.freq, props.onFreq)

    const bypass = root.querySelector('#dc-btn-bypass')
    if (bypass) {
      listen(bypass, 'click', () => props.onToggleBypass())
      activateWithKeys(bypass, props.onToggleBypass)
    }
    const brain = root.querySelector('#dc-btn-brain')
    if (brain) {
      const handler = () => {
        if (props.bypassOn) props.onBrainToggle()
      }
      listen(brain, 'click', handler)
      activateWithKeys(brain, handler)
    }
    const filterBtn = root.querySelector('#dc-btn-filter')
    if (filterBtn) {
      const handler = () => {
        if (props.bypassOn) props.onFilterCycle()
      }
      listen(filterBtn, 'click', handler)
      activateWithKeys(filterBtn, handler)
    }
    for (let i = 1; i <= 8; i++) {
      const step = root.querySelector(`#dc-step-${i}`)
      if (!step) continue
      const handler = () => {
        if (props.bypassOn) props.onStepCycle(i - 1)
      }
      listen(step, 'click', handler)
      activateWithKeys(step, handler)
    }
  })

  createEffect(() => {
    if (!root || !root.querySelector('svg')) return
    const knobs: Array<[string, number]> = [
      ['dc-knob-drive', props.drive],
      ['dc-knob-naked', props.naked],
      ['dc-knob-dressed', props.dressed],
      ['dc-knob-q', props.q],
      ['dc-knob-clock', props.clock],
      ['dc-knob-freq', props.freq],
    ]
    for (const [id, value] of knobs) {
      const knob = root.querySelector(`#${id}`)
      if (!knob) continue
      const pct = Math.round(clamp01(value) * 100)
      knob.setAttribute('aria-valuenow', String(pct))
      knob.setAttribute('aria-valuetext', `${pct}%`)
      const angle = -135 + clamp01(value) * 270
      knob.querySelectorAll('.dc-knob-rot').forEach((rot) => {
        rot.setAttribute('transform', `rotate(${angle})`)
      })
    }
    setPad(root.querySelector('#dc-btn-bypass'), props.bypassOn, 'url(#silicone-green)', 'url(#led-bloom-green)')
    const bypass = root.querySelector('#dc-btn-bypass')
    if (bypass) bypass.setAttribute('aria-checked', String(props.bypassOn))
    setPad(root.querySelector('#dc-btn-brain'), props.brainOn, 'url(#pad-warm-white)', 'url(#led-bloom-white)')
    const brain = root.querySelector('#dc-btn-brain')
    if (brain) brain.setAttribute('aria-pressed', String(props.brainOn))
    const filterOn = props.filter !== 'lp'
    setPad(root.querySelector('#dc-btn-filter'), filterOn, 'url(#silicone-green)', 'url(#led-bloom-green)')
    const filterBtn = root.querySelector('#dc-btn-filter')
    if (filterBtn) {
      filterBtn.setAttribute('aria-pressed', String(filterOn))
      filterBtn.setAttribute('aria-label', `Filter type ${props.filter.toUpperCase()}`)
    }
    for (let i = 1; i <= 8; i++) {
      const step = root.querySelector(`#dc-step-${i}`)
      if (!step) continue
      const mask = 1 << (i - 1)
      const active = (props.bits & mask) !== 0
      const inverted = (props.invert & mask) !== 0
      step.setAttribute('aria-pressed', String(active))
      step.setAttribute(
        'aria-label',
        `Bit ${i} ${STEP_LABELS[i - 1]}${inverted ? ' inverted' : active ? ' on' : ' muted'}`,
      )
      const rects = step.querySelectorAll('rect')
      const face = rects[1]
      const edge = rects[2]
      if (face) {
        face.setAttribute('fill', STEP_ON_FILL[i - 1])
        face.setAttribute('fill-opacity', active ? '1' : '0.45')
        if (active && STEP_ON_FILTER[i - 1]) face.setAttribute('filter', STEP_ON_FILTER[i - 1])
        else face.removeAttribute('filter')
      }
      if (edge) {
        if (inverted) {
          edge.setAttribute('stroke', '#e2694a')
          edge.setAttribute('stroke-width', '2')
          edge.setAttribute('opacity', '1')
        } else if (active) {
          edge.setAttribute('stroke', '#f0b64d')
          edge.setAttribute('stroke-width', '2')
          edge.setAttribute('opacity', '1')
        } else {
          edge.setAttribute('stroke', i === 4 || i === 6 ? '#ffbaa8' : '#ffffff')
          edge.setAttribute('stroke-width', '0.6')
          edge.setAttribute('opacity', i === 4 || i === 6 ? '0.45' : '0.6')
        }
      }
    }
  })

  onCleanup(() => {
    for (const fn of cleanups) fn()
    root.innerHTML = ''
  })

  return (
    <div class="dc-biscuit" role="group" aria-label="OTO Biscuit" ref={root} />
  )
}
