import { createSignal } from 'solid-js'

export type PipSession = {
  src: string
  type: string
  title: string
  poster?: string
  startAt: number
  href?: string
}

const [pip, setPip] = createSignal<PipSession | null>(null)

export const pipSession = pip

// Live position of the floating player, so reopening the same video in the
// video tab continues exactly where the PiP was instead of starting over.
export const pipProgress: { time: number; playing: boolean } = { time: 0, playing: false }

export function reportPipProgress(time: number, playing: boolean): void {
  pipProgress.time = Number.isFinite(time) ? time : 0
  pipProgress.playing = playing
}

export function openPip(session: PipSession): void {
  pipProgress.time = session.startAt
  pipProgress.playing = true
  setPip(session)
}

export function closePip(): void {
  setPip(null)
}
