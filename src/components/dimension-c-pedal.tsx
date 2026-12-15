import { createEffect, onCleanup, onMount } from 'solid-js'
import svgMarkup from '../assets/dimension-c.svg?raw'

type PedalProps = {
  enabled: boolean
  mode: number
  variant: 's' | 'sdd'
  onMode: (mode: number) => void
  onVariant: (variant: 's' | 'sdd') => void
  onToggle: () => void
}

const MODE_IND_ON = '#dc1c1c'
const MODE_IND_OFF = '#32353d'

export function DimensionCPedal(props: PedalProps) {
  let root!: HTMLDivElement
  const cleanups: Array<() => void> = []

  const activateOnKeys = (el: Element, fn: () => void) => {
    const onKey = (ev: Event) => {
      const key = (ev as KeyboardEvent).key
      if (key === 'Enter' || key === ' ') {
        ev.preventDefault()
        fn()
      }
    }
    el.addEventListener('keydown', onKey)
    cleanups.push(() => el.removeEventListener('keydown', onKey))
  }

  onMount(() => {
    root.innerHTML = svgMarkup
    for (let i = 1; i <= 4; i++) {
      const btn = root.querySelector(`#mode-btn-${i}`)
      if (!btn) continue
      const handler = () => {
        if (props.enabled) props.onMode(i - 1)
      }
      btn.addEventListener('click', handler)
      cleanups.push(() => btn.removeEventListener('click', handler))
      activateOnKeys(btn, handler)
    }
    const foot = root.querySelector('#rubber-footswitch')
    if (foot) {
      foot.addEventListener('click', props.onToggle)
      cleanups.push(() => foot.removeEventListener('click', props.onToggle))
      activateOnKeys(foot, props.onToggle)
    }
    const variantSwitch = root.querySelector('#dc-variant-switch')
    if (variantSwitch) {
      const handler = () => props.onVariant(props.variant === 's' ? 'sdd' : 's')
      variantSwitch.addEventListener('click', handler)
      cleanups.push(() => variantSwitch.removeEventListener('click', handler))
      activateOnKeys(variantSwitch, handler)
    }
  })

  createEffect(() => {
    if (!root || !root.querySelector('svg')) return
    for (let i = 1; i <= 4; i++) {
      const btn = root.querySelector(`#mode-btn-${i}`)
      if (!btn) continue
      const active = props.enabled && props.mode === i - 1
      btn.setAttribute('aria-pressed', String(active))
      const ind = btn.querySelector('.dc-mode-ind')
      if (ind) ind.setAttribute('fill', active ? MODE_IND_ON : MODE_IND_OFF)
    }
    const led = root.querySelector('#dc-check-led')
    if (led) led.classList.toggle('is-on', props.enabled)
    const isSdd = props.variant === 'sdd'
    const sw = root.querySelector('#dc-variant-switch')
    if (sw) sw.setAttribute('aria-checked', String(isSdd))
    const knob = root.querySelector('#dc-variant-knob')
    if (knob) knob.setAttribute('transform', isSdd ? 'translate(30 0)' : 'translate(0 0)')
    const foot = root.querySelector('#rubber-footswitch')
    if (foot) {
      foot.setAttribute('aria-checked', String(props.enabled))
      foot.classList.toggle('is-on', props.enabled)
    }
  })

  onCleanup(() => {
    for (const fn of cleanups) fn()
    root.innerHTML = ''
  })

  return (
    <div class="dc-pedal" role="group" aria-label="Boss Dimension C pedal" ref={root} />
  )
}
