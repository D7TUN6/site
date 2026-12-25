import { describe, expect, test } from 'bun:test'
import {
  getNowListening,
  ingestNowListening,
  nowListeningTtlMs,
} from '../lib/nowplaying.js'

describe('nowplaying realtime state', () => {
  test('publishes a verified track and expires it after the TTL', async () => {
    const ts = Date.now()
    const state = await ingestNowListening({
      title: 'Live Set 04',
      artist: 'D7TUN6',
      source: 'mpv',
      status: 'playing',
      length_ms: 3_600_000,
      position_ms: 12_000,
      ts_ms: ts,
      verified: true,
    })
    expect(state?.title).toBe('Live Set 04')
    expect(state?.artist).toBe('D7TUN6')
    expect(state?.lengthMs).toBe(3_600_000)
    expect(getNowListening(ts + 1_000).state?.title).toBe('Live Set 04')
    expect(getNowListening(ts + nowListeningTtlMs('mpv') + 1_000).stale).toBe(true)
    expect(getNowListening(ts + nowListeningTtlMs('mpv') + 1_000).state).toBeNull()
  })

  test('mobile shortcut heartbeat expires after 90 seconds', async () => {
    const ts = Date.now()
    await ingestNowListening({ title: 'Foobar track', artist: 'Artist', source: 'foobar-mobile', ts_ms: ts })
    expect(nowListeningTtlMs('foobar-mobile')).toBe(90_000)
    expect(getNowListening(ts + 89_000).state?.title).toBe('Foobar track')
    expect(getNowListening(ts + 91_000).state).toBeNull()
  })

  test('ignores third-party cover URLs and clears on empty title', async () => {
    await ingestNowListening({
      title: 'Track',
      artist: 'Artist',
      cover_url: 'https://evil.example/cover.jpg',
    })
    expect(getNowListening().state?.coverUrl).toBeNull()
    expect(await ingestNowListening({ title: '' })).toBeNull()
    expect(getNowListening().state).toBeNull()
  })
})
