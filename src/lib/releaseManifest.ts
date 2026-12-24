import { createRoot, createSignal } from 'solid-js'
import manifest from '@/generated/release-manifest.json'
import analogueManifestJson from '@/generated/analogue-manifest.json'
import exethylManifestJson from '@/generated/exethyl-manifest.json'
import unreleasesManifestJson from '@/generated/unreleases-manifest.json'
import { compareReleasesByDateDesc } from '@/lib/music'
import type { ReleaseEntry, ReleaseManifest } from '@/types/content'

export type MusicCollection = 'music' | 'analogue' | 'exethyl' | 'unreleases'

function createManifestLoader(bundled: ReleaseManifest, apiPath: string) {
  const [manifestSignal, setManifestSignal] = createRoot(() => createSignal<ReleaseManifest>(bundled))

  async function fetchLiveManifest(): Promise<ReleaseManifest> {
    const res = await fetch(apiPath, { cache: 'no-store' })
    if (!res.ok) throw new Error(`Failed to fetch manifest: ${res.status}`)
    return res.json() as Promise<ReleaseManifest>
  }

  // The bundled manifest is a build-time snapshot; refresh from the live API so
  // newly added/edited releases show up without waiting for a rebuild.
  if (typeof window !== 'undefined') {
    fetchLiveManifest()
      .then(setManifestSignal)
      .catch(() => {
        /* keep bundled snapshot */
      })
  }

  return {
    getAll: (): ReleaseEntry[] => manifestSignal().releases.slice().sort(compareReleasesByDateDesc),
    getBySlug: (slug: string): ReleaseEntry | null =>
      manifestSignal().releases.find((r) => r.slug === slug) ?? null,
    getGeneratedAt: (): string => manifestSignal().generatedAt,
    reload: async (): Promise<void> => {
      setManifestSignal(await fetchLiveManifest())
    },
    // Saves are debounced server-side, so a fixed delay can refresh before the
    // rebuild lands. Poll until the manifest actually changes.
    reloadAfterRebuild: async (timeoutMs = 20_000): Promise<void> => {
      const before = manifestSignal().generatedAt
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 750))
        try {
          const fresh = await fetchLiveManifest()
          setManifestSignal(fresh)
          if (fresh.generatedAt !== before) return
        } catch {
          /* keep polling until the deadline */
        }
      }
    },
  }
}

const digitalLoader = createManifestLoader(manifest as ReleaseManifest, '/api/releases/manifest')
const analogueManifest = createManifestLoader(
  analogueManifestJson as ReleaseManifest,
  '/api/analogue/releases/manifest',
)
const exethylManifest = createManifestLoader(
  exethylManifestJson as ReleaseManifest,
  '/api/exethyl/releases/manifest',
)
const unreleasesManifest = createManifestLoader(
  unreleasesManifestJson as ReleaseManifest,
  '/api/unreleases/releases/manifest',
)

export function getCollectionManifest(collection: MusicCollection) {
  if (collection === 'analogue') return analogueManifest
  if (collection === 'exethyl') return exethylManifest
  if (collection === 'unreleases') return unreleasesManifest
  return digitalLoader
}

export function collectionFromAdminBasePath(basePath: string): MusicCollection {
  if (basePath.includes('/analogue/')) return 'analogue'
  if (basePath.includes('/exethyl/')) return 'exethyl'
  if (basePath.includes('/unreleases/')) return 'unreleases'
  return 'music'
}

export async function reloadCollectionManifest(collection: MusicCollection): Promise<void> {
  return getCollectionManifest(collection).reload()
}

export async function reloadCollectionManifestAfterRebuild(collection: MusicCollection, timeoutMs = 20_000): Promise<void> {
  return getCollectionManifest(collection).reloadAfterRebuild(timeoutMs)
}

export function getAllReleases(): ReleaseEntry[] {
  return digitalLoader.getAll()
}

export function getReleaseBySlug(slug: string): ReleaseEntry | null {
  return digitalLoader.getBySlug(slug)
}

