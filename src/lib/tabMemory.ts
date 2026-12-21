// Remembers a page's switcher selection across reloads.
export function readTab<T extends string>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`tab:${key}`)
    return (value as T | null) ?? fallback
  } catch {
    return fallback
  }
}

export function writeTab(key: string, value: string): void {
  try {
    localStorage.setItem(`tab:${key}`, value)
  } catch {
    /* storage can be disabled */
  }
}
