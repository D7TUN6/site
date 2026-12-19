import { getAudioEngine } from '@/lib/audio/audio-engine.js'
import type { GlobalPlayerTrack, GlobalPlayerQueue } from '../types.js'

export function getTrackPlaybackUrl(track: GlobalPlayerTrack | undefined, queue: GlobalPlayerQueue | null): string {
  if (!track) return ''
  const slug = queue?.queueKey
  if (slug) {
    const quality = getAudioEngine().state.quality
    const prefix = queue?.collection && queue.collection !== 'music' ? `${queue.collection}:` : ''
    return `/api/stream/${prefix}${slug}::${track.index}?quality=${quality}`
  }
  if (track.url) return track.url
  return ''
}

export function buildSeekUrl(
  slug: string,
  trackIndex: number,
  quality: string,
  start: number,
  collection?: string,
): string {
  const prefix = collection && collection !== 'music' ? `${collection}:` : ''
  return `/api/stream/${prefix}${slug}::${trackIndex}?quality=${quality}&start=${start}`
}
