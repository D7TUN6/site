import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import {
  applySiteSettings,
  isSnowActive,
  isSnowTierAllowed,
  loadSiteSettings,
  type SiteSettings,
} from '@/lib/site-settings'

const originalDocument = globalThis.document

function installFakeDocument() {
  const classes = new Set<string>()
  const dataset: Record<string, string | undefined> = {}
  const root = {
    dataset,
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      toggle: (name: string, force?: boolean) => {
        if (force === undefined) {
          if (classes.has(name)) classes.delete(name)
          else classes.add(name)
          return classes.has(name)
        }
        if (force) classes.add(name)
        else classes.delete(name)
        return classes.has(name)
      },
      contains: (name: string) => classes.has(name),
    },
  }
  Object.defineProperty(globalThis, 'document', {
    value: { documentElement: root },
    configurable: true,
    writable: true,
  })
  return { dataset, classes }
}

const baseSettings: SiteSettings = {
  theme: 'dark',
  tier: 3,
  effects: true,
  snow: true,
  a11y: false,
}

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  Object.defineProperty(globalThis, 'document', {
    value: originalDocument,
    configurable: true,
    writable: true,
  })
})

describe('xsnow settings', () => {
  it('allows snow only from performance tier 2 up', () => {
    expect(isSnowTierAllowed(0)).toBe(false)
    expect(isSnowTierAllowed(1)).toBe(false)
    expect(isSnowTierAllowed(2)).toBe(true)
    expect(isSnowTierAllowed(3)).toBe(true)
    expect(isSnowTierAllowed(4)).toBe(true)
  })

  it('turns snow off on low tiers regardless of the saved switch', () => {
    for (const tier of [0, 1] as const) {
      expect(isSnowActive({ ...baseSettings, tier })).toBe(false)
      expect(isSnowActive({ ...baseSettings, tier, snow: false })).toBe(false)
    }
    for (const tier of [2, 3, 4] as const) {
      expect(isSnowActive({ ...baseSettings, tier })).toBe(true)
      expect(isSnowActive({ ...baseSettings, tier, snow: false })).toBe(false)
    }
  })

  it('auto turns off snow and blocks it on low performance tiers', () => {
    const { classes } = installFakeDocument()
    applySiteSettings({ ...baseSettings, tier: 1, snow: true })
    expect(classes.has('snow-off')).toBe(true)
    applySiteSettings({ ...baseSettings, tier: 2, snow: true })
    expect(classes.has('snow-off')).toBe(false)
    applySiteSettings({ ...baseSettings, tier: 3, snow: false })
    expect(classes.has('snow-off')).toBe(true)
  })

  it('defaults the snow switch on for old saved settings', () => {
    window.localStorage.setItem(
      'd7tun6-site-settings',
      JSON.stringify({ theme: 'light', tier: 3, effects: false, a11y: false }),
    )
    const loaded = loadSiteSettings()
    expect(loaded.snow).toBe(true)
    expect(loaded.theme).toBe('light')
    expect(loaded.effects).toBe(false)
  })

  it('persists the snow switch value when present', () => {
    window.localStorage.setItem(
      'd7tun6-site-settings',
      JSON.stringify({ theme: 'dark', tier: 3, effects: true, snow: false, a11y: false }),
    )
    expect(loadSiteSettings().snow).toBe(false)
  })
})
