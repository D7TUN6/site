import { describe, expect, test } from 'bun:test'
import { parseIcecastStatus, pickRadioSource } from '../lib/icecast-status.js'

const LIVE_STATUS = `{"icestats":{"source":[{"artist":"d7tun6 F M","audio_info":"channels=1;quality=1.;samplerate=48000","genre":"SSTV","listenurl":"http://radio.d7tun6.site:8000/sstv.ogg","quality":1.,"title":"sstv transmission"},{"artist":"D7TUN6","audio_info":"channels=2;quality=0.5;samplerate=44100","genre":"Electronic","listenurl":"http://radio.d7tun6.site:8000/stream.ogg","quality":"0.5","title":"Poignant"}]}}`

describe('icecast status parsing', () => {
  test('accepts Icecast XSL numbers ending in a bare dot', () => {
    const status = parseIcecastStatus(LIVE_STATUS)
    expect(status.icestats?.source).toHaveLength(2)
    const source = pickRadioSource(status, '/stream.ogg', '/sstv.ogg')
    expect(source?.title).toBe('Poignant')
    expect(source?.artist).toBe('D7TUN6')
  })

  test('single source object is accepted', () => {
    const status = parseIcecastStatus('{"icestats":{"source":{"listenurl":"http://x/stream.ogg","title":"Acid Tears","quality":1.}}}')
    expect(pickRadioSource(status, '/stream.ogg', '/sstv.ogg')?.title).toBe('Acid Tears')
  })

  test('does not pick the SSTV mount as the music stream', () => {
    const status = parseIcecastStatus('{"icestats":{"source":[{"listenurl":"http://x/sstv.ogg","title":"sstv transmission"}]}}')
    expect(pickRadioSource(status, '/stream.ogg', '/sstv.ogg')).toBeNull()
  })
})
