import { createEffect, onCleanup, onMount } from 'solid-js'
import svgMarkup from '../assets/roland-space-echo.svg?raw'

type SpaceEchoProps = {
  treble: number
  bass: number
  reverbVolume: number
  rate: number
  intensity: number
  echoVolume: number
  mode: number
  powerOn: boolean
  vuAngle: number
  vuPeak: boolean
  onTreble: (v: number) => void
  onBass: (v: number) => void
  onReverbVolume: (v: number) => void
  onRate: (v: number) => void
  onIntensity: (v: number) => void
  onEchoVolume: (v: number) => void
  onMode: (v: number) => void
  onTogglePower: () => void
}

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

const MODE_ANGLES = [-136, -112, -87, -64, -34, -7, 24, 53, 83, 114, 142, 180]

export function SpaceEchoGear(props: SpaceEchoProps) {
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

  onMount(() => {
    root.innerHTML = svgMarkup
    wireKnob('mv-knob-bass', () => props.bass, props.onBass)
    wireKnob('mv-knob-treble', () => props.treble, props.onTreble)
    wireKnob('mv-knob-reverb', () => props.reverbVolume, props.onReverbVolume)
    wireKnob('mv-knob-rate', () => props.rate, props.onRate)
    wireKnob('mv-knob-intensity', () => props.intensity, props.onIntensity)
    wireKnob('mv-knob-echo', () => props.echoVolume, props.onEchoVolume)
    wireKnob('mv-knob-mode', () => (props.mode - 1) / 11, (v) => props.onMode(Math.round(v * 11) + 1))
    const power = root.querySelector('#mv-power-switch')
    if (power) {
      listen(power, 'click', () => props.onTogglePower())
      activateWithKeys(power, props.onTogglePower)
    }
    applyState()
  })

  const applyState = () => {
    if (!root || !root.querySelector('svg')) return
    const knobs: Array<[string, number]> = [
      ['mv-knob-bass', props.bass],
      ['mv-knob-treble', props.treble],
      ['mv-knob-reverb', props.reverbVolume],
      ['mv-knob-rate', props.rate],
      ['mv-knob-intensity', props.intensity],
      ['mv-knob-echo', props.echoVolume],
      ['mv-knob-mode', (props.mode - 1) / 11],
    ]
    for (const [id, value] of knobs) {
      const knob = root.querySelector(`#${id}`)
      if (!knob) continue
      const pct = Math.round(clamp01(value) * 100)
      knob.setAttribute('aria-valuenow', String(pct))
      knob.setAttribute('aria-valuetext', `${pct}%`)
      const angle =
        id === 'mv-knob-mode'
          ? MODE_ANGLES[Math.max(0, Math.min(11, props.mode - 1))]
          : -135 + clamp01(value) * 270
      knob.querySelectorAll('.dc-knob-rot').forEach((rot) => {
        rot.setAttribute('transform', `rotate(${angle} 100 100)`)
      })
    }
    const needle = root.querySelector('#mv-vu-needle-g')
    if (needle) {
      needle.setAttribute('transform', `rotate(${props.vuAngle + 34} 64 58)`)
    }
    const setLed = (id: string, on: boolean, onFill: string, onFilter: string, offFill: string) => {
      const led = root.querySelector(`#${id}`)
      if (!led) return
      led.setAttribute('fill', on ? onFill : offFill)
      if (on && onFilter) led.setAttribute('filter', onFilter)
      else led.removeAttribute('filter')
    }
    setLed('mv-led-peak', props.vuPeak, 'url(#ruby-jewel)', '', '#4a0d16')
    setLed('mv-led-power', props.powerOn, 'url(#ruby-jewel)', '', '#4a0d16')
    const sw = root.querySelector('#mv-power-switch')
    if (sw) sw.setAttribute('aria-checked', String(props.powerOn))
    const lever = root.querySelector('#mv-power-lever')
    if (lever) {
      lever.setAttribute('transform', `scale(1 ${props.powerOn ? 1 : -1})`)
    }
  }

  createEffect(applyState)

  onCleanup(() => {
    for (const fn of cleanups) fn()
    root.innerHTML = ''
  })

  return (
    <div class="dc-spaceecho" role="group" aria-label="Roland Space Echo RE-201" ref={root} />
  )
}
