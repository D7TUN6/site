import { createSignal } from 'solid-js'

export type PipSession = {
  src: string
  type: string
  title: string
  poster?: string
  startAt: number
}

const [pip, setPip] = createSignal<PipSession | null>(null)

export const pipSession = pip

export function openPip(session: PipSession): void {
  setPip(session)
}

export function closePip(): void {
  setPip(null)
}
