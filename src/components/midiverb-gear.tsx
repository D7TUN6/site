import { createEffect, onCleanup, onMount } from 'solid-js'
import svgMarkup from '../assets/alesis-midiverb.svg?raw'

type MidiverbProps = {
  input: number
  mix: number
  output: number
  ovld: boolean
  signalOn: boolean
  enabled: boolean
  digits: string
  mode: string
  onInput: (v: number) => void
  onMix: (v: number) => void
  onOutput: (v: number) => void
  onDigit: (digit: number) => void
  onPatch: () => void
  onProg: () => void
  onChan: () => void
  onStore: () => void
}

const SEGMENTS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
}

const SEG_LIT = '#ff3a26'
const SEG_OFF = '#4d1210'

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

export function MidiverbGear(props: MidiverbProps) {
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
        el.classList.add('is-pressed')
        fn()
      }
    })
    listen(el, 'keyup', () => el.classList.remove('is-pressed'))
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
      set(clamp01(get() + (ev.deltaY < 0 ? 0.02 : -0.02)))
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

  const invokeButton = (key: string) => {
    if (!props.enabled) return
    if (key === 'patch') props.onPatch()
    else if (key === 'prog') props.onProg()
    else if (key === 'chan') props.onChan()
    else if (key === 'store') props.onStore()
    else if (key.length === 1) props.onDigit(Number(key))
  }

  onMount(() => {
    root.innerHTML = svgMarkup
    wireKnob('mv-knob-input', () => props.input, props.onInput)
    wireKnob('mv-knob-mix', () => props.mix, props.onMix)
    wireKnob('mv-knob-output', () => props.output, props.onOutput)
    root.querySelectorAll('[data-mv-btn]').forEach((btn) => {
      const key = btn.getAttribute('data-mv-btn') || ''
      const run = () => invokeButton(key)
      listen(btn, 'click', run)
      activateWithKeys(btn, run)
    })
    applyState()
  })

  const applyState = () => {
    if (!root || !root.querySelector('svg')) return
    const knobs: Array<[string, number]> = [
      ['mv-knob-input', props.input],
      ['mv-knob-mix', props.mix],
      ['mv-knob-output', props.output],
    ]
    for (const [id, value] of knobs) {
      const knob = root.querySelector(`#${id}`)
      if (!knob) continue
      const pct = Math.round(clamp01(value) * 100)
      knob.setAttribute('aria-valuenow', String(pct))
      knob.setAttribute('aria-valuetext', `${pct}%`)
      const angle = -135 + clamp01(value) * 270
      knob.querySelectorAll('.dc-knob-rot').forEach((rot) => {
        rot.setAttribute('transform', `rotate(${angle} 100 100)`)
      })
    }
    const setAttr = (el: Element, name: string, value: string | null) => {
      if (value === null) {
        if (el.hasAttribute(name)) el.removeAttribute(name)
        return
      }
      if (el.getAttribute(name) !== value) el.setAttribute(name, value)
    }
    const setLed = (id: string, on: boolean, onFill: string, onFilter: string, offFill: string) => {
      const led = root.querySelector(`#${id}`)
      if (!led) return
      setAttr(led, 'fill', on ? onFill : offFill)
      setAttr(led, 'filter', on && onFilter ? onFilter : null)
    }
    setLed('mv-led-ovld', props.enabled && props.ovld, '#ff2222', 'url(#segmentGlow)', 'url(#ledRedOff)')
    setLed('mv-led-signal', props.signalOn, 'url(#ledGreenActive)', 'url(#greenLedGlow)', '#1d3a24')
    const indicators: Array<[string, string]> = [
      ['mv-ind-patch', 'patch'],
      ['mv-ind-prog', 'prgm'],
      ['mv-ind-chan', 'chan'],
    ]
    for (const [id, mode] of indicators) {
      setLed(id, props.enabled && props.mode === mode, '#ff2020', 'url(#segmentGlow)', 'url(#ledRedOff)')
    }
    const modeButtons: Array<[string, string]> = [
      ['patch', 'patch'],
      ['prog', 'prgm'],
      ['chan', 'chan'],
    ]
    for (const [key, mode] of modeButtons) {
      const btn = root.querySelector(`[data-mv-btn="${key}"]`)
      if (btn) btn.setAttribute('aria-pressed', String(props.mode === mode))
    }
    const chars = props.digits.padStart(2, ' ').slice(0, 2)
    for (let d = 1; d <= 2; d++) {
      const char = chars[d - 1] ?? ' '
      const segs = SEGMENTS[char] ?? ''
      root.querySelector(`#mv-digit-${d}`)?.classList.toggle('is-pending', props.enabled && char === ' ')
      root.querySelectorAll(`#mv-digit-${d} .mv-seg`).forEach((seg) => {
        const name = seg.getAttribute('data-seg') || ''
        const lit = props.enabled && segs.includes(name)
        setAttr(seg, 'visibility', null)
        setAttr(seg, 'fill', lit ? SEG_LIT : SEG_OFF)
        setAttr(seg, 'filter', lit ? 'url(#segmentGlow)' : null)
      })
      const dp = root.querySelector(`#mv-dp-${d}`)
      if (dp) {
        setAttr(dp, 'fill', props.enabled ? '#ff2020' : '#57121c')
        setAttr(dp, 'filter', props.enabled ? 'url(#pointGlow)' : null)
      }
    }
  }

  createEffect(applyState)

  onCleanup(() => {
    for (const fn of cleanups) fn()
    root.innerHTML = ''
  })

  return (
    <div class="dc-midiverb" role="group" aria-label="Alesis Midiverb II" ref={root} />
  )
}
