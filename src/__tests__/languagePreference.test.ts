// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'bun:test'
import {
  readPreferredLanguage,
  resolvePreferredLanguage,
  persistPreferredLanguage,
  PREFERRED_LANGUAGE_STORAGE_KEY,
} from '@/lib/languagePreference'

beforeEach(() => {
  if (typeof window !== 'undefined') {
    window.localStorage.clear()
  }
})

describe('readPreferredLanguage', () => {
  it('returns null when window is undefined', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.defineProperty(globalThis, 'window', { value: undefined, configurable: true })
    expect(readPreferredLanguage()).toBeNull()
    if (desc) Object.defineProperty(globalThis, 'window', desc)
  })

  it('returns null when no stored preference', () => {
    expect(readPreferredLanguage()).toBeNull()
  })

  it('returns "en" when stored', () => {
    window.localStorage.setItem(PREFERRED_LANGUAGE_STORAGE_KEY, 'en')
    expect(readPreferredLanguage()).toBe('en')
  })

  it('returns null for legacy "ru" stored value', () => {
    window.localStorage.setItem(PREFERRED_LANGUAGE_STORAGE_KEY, 'ru')
    expect(readPreferredLanguage()).toBeNull()
  })

  it('returns null for invalid stored value', () => {
    window.localStorage.setItem(PREFERRED_LANGUAGE_STORAGE_KEY, 'fr')
    expect(readPreferredLanguage()).toBeNull()
  })
})

describe('resolvePreferredLanguage', () => {
  it('returns stored preference when available', () => {
    window.localStorage.setItem(PREFERRED_LANGUAGE_STORAGE_KEY, 'en')
    expect(resolvePreferredLanguage()).toBe('en')
  })

  it('returns "en" when no preference and navigator has no Russian', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      value: { languages: ['en-US', 'en'], language: 'en-US' },
      configurable: true,
    })
    expect(resolvePreferredLanguage()).toBe('en')
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
  })

  it('returns "en" even when navigator language is Russian', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', {
      value: { languages: ['ru-RU', 'ru'], language: 'ru-RU' },
      configurable: true,
    })
    expect(resolvePreferredLanguage()).toBe('en')
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
  })

  it('returns "en" when navigator is undefined', () => {
    const desc = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true })
    expect(resolvePreferredLanguage()).toBe('en')
    if (desc) Object.defineProperty(globalThis, 'navigator', desc)
  })
})

describe('persistPreferredLanguage', () => {
  it('stores language preference', () => {
    persistPreferredLanguage('en')
    expect(window.localStorage.getItem(PREFERRED_LANGUAGE_STORAGE_KEY)).toBe('en')
  })

  it('overwrites previous preference', () => {
    persistPreferredLanguage('en')
    persistPreferredLanguage('en')
    expect(window.localStorage.getItem(PREFERRED_LANGUAGE_STORAGE_KEY)).toBe('en')
  })

  it('does not throw when window is undefined', () => {
    const origWindow = globalThis.window
    delete (globalThis as { window?: unknown }).window
    expect(() => persistPreferredLanguage('en')).not.toThrow()
    ;(globalThis as { window?: unknown }).window = origWindow
  })
})
