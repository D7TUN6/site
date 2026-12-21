import { createEffect, onCleanup, type Accessor } from 'solid-js'

const WHEEL_STEP = 40
const WHEEL_COOLDOWN_MS = 180

let lockCount = 0
let savedOverflow = ''
let savedOverscroll = ''

function lockPageScroll() {
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow
    savedOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'contain'
  }
  lockCount += 1
}

function unlockPageScroll() {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount > 0) return
  document.body.style.overflow = savedOverflow
  document.body.style.overscrollBehavior = savedOverscroll
}

/**
 * While a lightbox is open, block page scrolling and turn the wheel into
 * previous/next navigation when the lightbox holds more than one image.
 */
export function useLightboxScroll(open: Accessor<boolean>, count: Accessor<number>, step: (delta: number) => void) {
  createEffect(() => {
    if (!open()) return
    lockPageScroll()
    let accumulated = 0
    let lockedUntil = 0
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      if (count() <= 1) return
      const now = performance.now()
      if (now < lockedUntil) return
      accumulated += Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (Math.abs(accumulated) < WHEEL_STEP) return
      step(accumulated > 0 ? 1 : -1)
      accumulated = 0
      lockedUntil = now + WHEEL_COOLDOWN_MS
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    onCleanup(() => {
      window.removeEventListener('wheel', onWheel)
      unlockPageScroll()
    })
  })
}
