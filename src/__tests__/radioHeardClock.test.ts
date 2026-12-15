import { describe, it, expect } from 'bun:test'
import { RadioHeardClock, type RadioServerTrack } from '@/features/player/radioHeardClock'

function track(
  title: string,
  startTimestamp: number,
  duration: number,
  source: RadioServerTrack['source'] = 'live',
): RadioServerTrack {
  return { title, artist: 'D7TUN6', album: 'music', coverUrl: null, startTimestamp, duration, source }
}

describe('RadioHeardClock', () => {
  it('anchors the first track on the air position at connect', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 162)
    clock.reorient(0, 50_000, snow) // air elapsed 40s, element 0
    const r = clock.observe(1, 51_000, snow)
    expect(r?.track.title).toBe('Snowgazer')
    expect(r?.elapsed).toBeCloseTo(41, 5)
    expect(r?.elementDriven).toBe(false)
  })

  it('does NOT switch while the announced track is still inside the buffer lead', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 162)
    clock.reorient(0, 50_000, snow, 2) // listener 2s behind the air
    // Air boundary of Snowgazer at wall 172000; server observes "drain" at
    // 172100 while the ear is still 2s behind it.
    const drain = track('drain', 172_100, 299.52)
    let r = clock.observe(120.1, 172_100, drain, 2)
    expect(r?.track.title).toBe('Snowgazer')
    expect(r?.elapsed).toBeCloseTo(158.1, 5) // still hearing the old track

    // One lead later (wall 174100) the ear reaches drain.
    r = clock.observe(122.1, 174_100, drain, 2)
    expect(r?.track.title).toBe('drain')
    expect(r?.elapsed).toBe(0)
    expect(r?.elementDriven).toBe(true)
    expect(r?.boundaryCount).toBe(1)
  })

  it('switches at the heard crossfade boundary, not at the previous file duration (lag regression)', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 162)
    clock.reorient(0, 50_000, snow, 2)
    // Liquidsoap starts drain four seconds before Snowgazer's file ends; the
    // server observes the new title at 168000 (crossfade start).
    const drain = track('drain', 168_000, 299.52)
    let r = clock.observe(118, 168_000, drain, 2)
    expect(r?.track.title).toBe('Snowgazer')

    // Ear reaches it at wall 170000 -> element ct 120, still short of 162.
    r = clock.observe(120, 170_000, drain, 2)
    expect(r?.track.title).toBe('drain')
    expect(r?.elapsed).toBeCloseTo(0, 5)
    expect(r?.boundaryCount).toBe(1)
  })

  it('tracks the element clock 1:1 after adopting a track', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 162)
    clock.reorient(0, 50_000, snow, 2)
    const drain = track('drain', 172_100, 299.52)
    clock.observe(120.1, 172_100, drain, 2)
    let r = clock.observe(122.1, 174_100, drain, 2)
    expect(r?.track.title).toBe('drain')
    expect(r?.elapsed).toBeCloseTo(0, 5)

    r = clock.observe(123.1, 175_100, drain, 2)
    expect(r?.track.title).toBe('drain')
    expect(r?.elapsed).toBeCloseTo(1, 5)

    // Next boundary: drain air start 172100 + 299.52s, observed as fallen at
    // 471720; the ear reaches it at wall 473720 -> ct 421.72.
    const fallen = track('fallen_kingdom', 471_720, 101.142857)
    r = clock.observe(421.72, 473_720, fallen, 2)
    expect(r?.track.title).toBe('fallen_kingdom')
    expect(r?.elapsed).toBeCloseTo(0, 5)
    expect(r?.boundaryCount).toBe(2)
  })

  it('preserves sub-poll overshoot when the ear crosses late', () => {
    const clock = new RadioHeardClock()
    const a = track('A', 0, 30)
    clock.reorient(0, 0, a)
    const b = track('B', 30_000, 30)
    const r = clock.observe(30.4, 30_400, b) // poll 400ms after the boundary
    expect(r?.track.title).toBe('B')
    expect(r?.elapsed).toBeCloseTo(0.4, 5)
  })

  it('treats same-title re-airings as distinct boundaries via startTimestamp', () => {
    const clock = new RadioHeardClock()
    const a = track('loop', 0, 20)
    clock.reorient(0, 0, a)
    // Air plays "loop" twice back to back; the announcement restamps.
    const a2 = track('loop', 20_000, 20)
    let r = clock.observe(19.9, 19_900, a2) // still hearing first loop
    expect(r?.track.title).toBe('loop')
    expect(r?.elapsed).toBeCloseTo(19.9, 5)
    expect(r?.boundaryCount).toBe(0)

    r = clock.observe(20.1, 20_100, a2)
    expect(r?.track.title).toBe('loop')
    expect(r?.boundaryCount).toBe(1)
    expect(r?.elapsed).toBeCloseTo(0.1, 5)
  })

  it('rolls a same-title re-airing the server could not restamp', () => {
    const clock = new RadioHeardClock()
    const a = track('loop', 0, 20)
    clock.reorient(0, 0, a)
    const r = clock.observe(20.5, 20_500, a) // identical announcement
    expect(r?.track.title).toBe('loop')
    expect(r?.boundaryCount).toBe(1)
    expect(r?.elapsed).toBeCloseTo(0.5, 5)
  })

  it('does not re-adopt the same announcement repeatedly', () => {
    const clock = new RadioHeardClock()
    const a = track('A', 0, 30)
    clock.reorient(0, 0, a)
    const b = track('B', 30_000, 30)
    const atCross = clock.observe(30, 30_000, b)
    expect(atCross?.track.title).toBe('B')
    // Next poll still reports the same boundary (same title+startTimestamp).
    const again = clock.observe(31, 31_000, b)
    expect(again?.track.title).toBe('B')
    expect(again?.elapsed).toBeCloseTo(1, 5)
    expect(again?.boundaryCount).toBe(1)
  })

  it('reorients on reconnect when currentTime is zeroed', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 500)
    clock.reorient(0, 50_000, snow) // startCt -40
    let r = clock.observe(100, 150_000, snow)
    expect(r?.elapsed).toBeCloseTo(140, 5)

    // Element reloads: currentTime drops to 0.5 at wall 150500.
    r = clock.observe(0.5, 150_500, snow)
    expect(r?.track.title).toBe('Snowgazer')
    expect(r?.elapsed).toBeCloseTo(140.5, 5)

    r = clock.observe(1.5, 151_500, snow)
    expect(r?.elapsed).toBeCloseTo(141.5, 5)
  })

  it('ignores small backwards currentTime jitter', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 500)
    clock.reorient(0, 50_000, snow)
    clock.observe(100, 150_000, snow)
    const r = clock.observe(99.2, 150_800, snow) // 0.8s back, not a reload
    expect(r?.elapsed).toBeCloseTo(139.2, 5)
  })

  it('subtracts the decoded buffer lead from the first air anchor', () => {
    const clock = new RadioHeardClock()
    const snow = track('Snowgazer', 10_000, 162)
    // Air is 40s in, but the listener is 3.5s behind the live source.
    clock.reorient(0, 50_000, snow, 3.5)
    const r = clock.observe(1, 51_000, snow, 3.5)
    expect(r?.track.title).toBe('Snowgazer')
    expect(r?.elapsed).toBeCloseTo(37.5, 5)
  })

  it('waits for the lead before adopting an uncatalogued track', () => {
    const clock = new RadioHeardClock()
    const a = track('A', 1_000, 30)
    clock.reorient(0, 31_000, a, 2) // air elapsed 30s, listener 2s behind
    const ghost = track('Ghost upload', 31_000, 0)
    // Announcement arrived, but the ear is still 2s behind it.
    let r = clock.observe(1, 32_000, ghost, 2)
    expect(r?.track.title).toBe('A')
    // Once the buffer lead has elapsed and A ends, adopt and start at zero.
    r = clock.observe(2, 33_000, ghost, 2)
    expect(r?.track.title).toBe('Ghost upload')
    // The uncatalogued track advances from the element clock.
    r = clock.observe(3, 34_000, ghost, 2)
    expect(r?.elapsed).toBeCloseTo(1, 5)
  })

  it('adopts an uncatalogued track mid-airing once its lead has passed', () => {
    const clock = new RadioHeardClock()
    const a = track('A', 30_000, 30)
    clock.reorient(0, 60_000, a)
    // The ghost started 5s ago; the ear is already inside it.
    const ghost = track('Ghost upload', 60_000, 0)
    const r = clock.observe(5, 65_000, ghost)
    expect(r?.track.title).toBe('Ghost upload')
    expect(r?.elapsed).toBeCloseTo(5, 5)
  })
})
