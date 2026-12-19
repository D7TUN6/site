import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, stat, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import JSZip from 'jszip'
import { convertAudioToFormatProgress, cacheKeyFromOpts, exists, existsNonEmpty, probeAudioDuration, runRebuild } from './media-convert.js'
import type { ConvertAudioOpts, AudioMetadata, AudioFormat, AudioBitDepth, AudioChannels, AudioResampler, AudioBitrateMode } from './media-convert.js'

const SLUG_RE = /^[a-z0-9-]{1,128}$/
const TRACK_INDEX_RE = /^\d{1,3}$/

export type { AudioFormat, AudioBitDepth, AudioChannels, AudioResampler, AudioBitrateMode }

export type DownloadOptions = {
  format: AudioFormat
  sampleRate: number
  bitDepth: AudioBitDepth
  channels: AudioChannels
  resampler: AudioResampler
  bitrateMode: AudioBitrateMode
  bitrate: number
}

type ManifestTrack = { index: number; title: string; sourceUrl: string | null; previewUrl?: string | null; sourceSampleRate?: number | null }
type ManifestRelease = { slug: string; sourceDirName?: string; albumName?: string; coverUrl?: string | null; releaseDate?: string; releaseType?: string | null; genre?: { en?: string; ru?: string }; tracks: ManifestTrack[] }

export class PublicRequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'PublicRequestError'
    this.status = status
  }
}

const SUPPORTED_FORMATS: AudioFormat[] = ['wav', 'flac', 'ogg-opus', 'ogg-vorbis', 'aiff', 'raw']

export type JobEvent =
  | { type: 'meta'; trackCount: number; tracks: Array<{ index: number; title: string }> }
  | { type: 'convert-start'; track: number; title: string }
  | { type: 'convert-progress'; track: number; progress: number }
  | { type: 'convert-done'; track: number }
  | { type: 'zip-progress'; progress: number }
  | { type: 'done'; filePath: string; filename: string }
  | { type: 'error'; error: string }
  // Regeneration events
  | { type: 'regenerating'; slug: string; index: number; total: number; message: string }
  | { type: 'release-done'; slug: string; message: string }
  | { type: 'release-error'; slug: string; error: string }
  | { type: 'manifest-start' }
  | { type: 'manifest-done' }
  | { type: 'all-done'; message: string }

type JobState = {
  id: string
  slug: string
  release: ManifestRelease
  opts: DownloadOptions
  trackIndex: number | null
  emitter: EventEmitter
  done: boolean
  error?: string
  filePath?: string
  filename?: string
  events: unknown[]
  createdAt: number
}

export class ReleaseDownloadService {
  #root: string
  #manifestPath: string
  #mediaRelDir: string
  #releaseBySlug = new Map<string, ManifestRelease>()
  #cacheVersionBySlug = new Map<string, { version: number; mtime: number }>()
  #jobs = new Map<string, JobState>()
  /** Track which cache keys have been generated per slug */
  #cacheKeysBySlug = new Map<string, Set<string>>()
  #jobTtl = 30 * 60 * 1000 // 30 minutes
  #cleanupTimer: ReturnType<typeof setInterval> | null = null
  #regenerationTimer: ReturnType<typeof setTimeout> | null = null

  constructor({ root, manifestPath, mediaRelDir = 'music' }: { root: string; manifestPath: string; mediaRelDir?: string }) {
    this.#root = root
    this.#manifestPath = manifestPath
    this.#mediaRelDir = mediaRelDir
  }

  async bootstrap() {
    let releases: ManifestRelease[] = []
    try {
      const raw = await readFile(this.#manifestPath, 'utf8')
      const parsed = JSON.parse(raw) as { releases?: ManifestRelease[] }
      releases = Array.isArray(parsed.releases) ? parsed.releases : []
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | null)?.code
      if (code !== 'ENOENT') throw err
    }
    this.#releaseBySlug = new Map(releases.map((entry) => [entry.slug, entry]))
    // Load existing cache keys from disk
    await this.#loadCacheKeys()
    this.#cleanupTimer = setInterval(() => this.#cleanupOldJobs(), 5 * 60 * 1000)
    this.#cleanupTimer.unref?.()
  }

  /** Re-read the manifest after a rebuild so new/edited releases are downloadable. */
  async reloadManifest() {
    try {
      const raw = await readFile(this.#manifestPath, 'utf8')
      const parsed = JSON.parse(raw) as { releases?: ManifestRelease[] }
      const releases = Array.isArray(parsed.releases) ? parsed.releases : []
      this.#releaseBySlug = new Map(releases.map((entry) => [entry.slug, entry]))
    } catch (err) {
      console.error('Failed to reload release manifest:', err)
    }
  }

  /** Drop a deleted release from memory so it can no longer be downloaded. */
  removeRelease(slug: string) {
    this.#releaseBySlug.delete(slug)
    this.#cacheKeysBySlug.delete(slug)
    this.#cacheVersionBySlug.delete(slug)
  }

  /** Scan all release cache dirs to discover existing cache keys */
  async #loadCacheKeys() {
    for (const [slug, release] of this.#releaseBySlug) {
      const albumDir = release.sourceDirName ?? release.slug
      const tracksDir = path.resolve(this.#root, 'public', 'media', this.#mediaRelDir, albumDir, 'tracks', 'cache')
      try {
        const entries = await readdir(tracksDir).catch(() => [] as string[])
        const keys = new Set<string>()
        for (const entry of entries) {
          if (entry.startsWith('.')) continue
          keys.add(entry)
        }
        if (keys.size > 0) this.#cacheKeysBySlug.set(slug, keys)
      } catch { /* ok */ }
    }
  }

  /** Called from admin routes when tracks/cover change */
  async invalidateCache(slug: string) {
    const release = this.#releaseBySlug.get(slug)
    if (!release) return
    const albumDir = release.sourceDirName ?? release.slug
    await this.#bumpCacheVersion(slug, albumDir)
    this.reloadRelease(slug)
    // Schedule background regeneration of stale caches
    this.#scheduleRegeneration(slug)
  }

  /** Debounced background regeneration of cached tracks and ZIPs for a slug */
  #scheduleRegeneration(slug: string) {
    if (this.#regenerationTimer) clearTimeout(this.#regenerationTimer)
    this.#regenerationTimer = setTimeout(async () => {
      this.#regenerationTimer = null
      try {
        await this.#regenerateCaches(slug)
      } catch (err) {
        console.error('Background cache regeneration failed:', slug, err)
      }
    }, 10_000) // 10s debounce
  }

  async #regenerateCaches(slug: string) {
    const release = this.#releaseBySlug.get(slug)
    if (!release) return
    const albumDir = release.sourceDirName ?? release.slug
    const cacheVersion = await this.#getCacheVersion(slug, albumDir)
    const existingKeys = this.#cacheKeysBySlug.get(slug)
    if (!existingKeys || existingKeys.size === 0) return

    console.log(`Background regeneration for ${slug} (v${cacheVersion})...`)

    for (const cacheKey of existingKeys) {
      // Build the key WITHOUT cacheVersion from old key pattern
      const oldKeyPattern = cacheKey
      const cacheDir = this.#getCacheDir(albumDir, oldKeyPattern)
      const zipFilename = `${slug}-wav.zip` // placeholder - we need the right format

      // We need to figure out the format from the cacheKey. The key is a hash + _vN.
      // Parse out the hash part (before _v).
      const vIdx = oldKeyPattern.lastIndexOf('_v')
      const formatHash = vIdx > 0 ? oldKeyPattern.slice(0, vIdx) : oldKeyPattern

      // Try to find converted files in this cache dir to determine the format
      try {
        const files = await readdir(cacheDir).catch(() => [] as string[])
        if (files.length === 0) continue

        // Find the audio extension from existing files
        const audioFile = files.find((f) => !f.endsWith('.zip'))
        if (!audioFile) continue
        const ext = path.extname(audioFile)
        const fmt = ext === '.opus' ? 'ogg-opus' : ext === '.ogg' ? 'ogg-vorbis' : ext.replace(/^\./, '') as AudioFormat
        const extNoDot = ext.replace(/^\./, '')

        // Compute new cache key/dir for the new version
        const newCacheKey = this.#downloadCacheKey(slug, albumDir, { format: fmt as AudioFormat, sampleRate: 44100, bitDepth: 16, channels: 2, resampler: 'none', bitrateMode: 'vbr', bitrate: 320 }, cacheVersion)
        const newCacheDir = this.#getCacheDir(albumDir, newCacheKey)
        await mkdir(newCacheDir, { recursive: true })

        // Re-convert each track
        const zip = new JSZip()
        let anyConverted = false

        for (const track of release.tracks) {
          const sourceAbs = this.#sourceAbsForTrack(track)
          if (!sourceAbs || !(await exists(sourceAbs))) continue

          const stem = this.#stemForTrack(track)
          const newCachedFile = path.join(newCacheDir, `${stem}${ext}`)

          if (!(await existsNonEmpty(newCachedFile))) {
            anyConverted = true
            const meta = this.#metadataForTrack(release, track)
            const coverAbs = this.#coverAbsForRelease(release)
            const coverExists = coverAbs ? await exists(coverAbs) : false
            await convertAudioToFormatProgress(sourceAbs, newCacheDir, stem, { format: fmt as AudioFormat, sampleRate: 44100, bitDepth: 16, channels: 2, resampler: 'none', bitrateMode: 'vbr', bitrate: 320 }, undefined, meta, coverExists ? coverAbs! : undefined)
          }

          zip.file(
            `tracks/${String(track.index).padStart(2, '0')} - ${track.title}.${extNoDot}`,
            createReadStream(newCachedFile),
            { binary: true },
          )
        }

        // Add cover
        if (release.coverUrl) {
          const coverAbs = path.resolve(this.#root, 'public', String(release.coverUrl).replace(/^\/+/, ''))
          try {
            if (await exists(coverAbs)) {
              zip.file(`cover${path.extname(coverAbs) || '.jpg'}`, createReadStream(coverAbs), { binary: true })
            }
          } catch { /* ok */ }
        }

        // Generate new ZIP
        const newZipFilename = path.basename(`${slug}-${fmt}.zip`)
        const newZipPath = path.join(newCacheDir, newZipFilename)
        if (!(await existsNonEmpty(newZipPath))) {
          const writeStream = createWriteStream(newZipPath)
          const zipStream = zip.generateNodeStream({
            type: 'nodebuffer',
            compression: 'DEFLATE',
            compressionOptions: { level: 3 },
            streamFiles: true,
          })
          await pipeline(zipStream, writeStream)
        }

        // Track the new cache key
        this.#cacheKeysBySlug.set(slug, new Set([...(this.#cacheKeysBySlug.get(slug) || []), newCacheKey]))

        // Remove the old cache dir
        if (anyConverted) {
          await rm(cacheDir, { recursive: true, force: true }).catch(() => {})
        }
      } catch (err) {
        console.error(`  Failed to regenerate cache key ${cacheKey}:`, err)
      }
    }

    console.log(`Background regeneration complete for ${slug}`)
  }

  /** Iterate all releases, bump cache version, and regenerate every cached format */
  async #processRegenerateAllJob(job: JobState) {
    const slugs = Array.from(this.#releaseBySlug.keys())
    let index = 0

    for (const slug of slugs) {
      index++
      this.#emit(job, { type: 'regenerating', slug, index, total: slugs.length, message: `${index}/${slugs.length} — ${slug}` } satisfies JobEvent)

      try {
        const release = this.#releaseBySlug.get(slug)!
        const albumDir = release.sourceDirName ?? release.slug

        // Bump cache version so old caches are invalidated
        await this.#bumpCacheVersion(slug, albumDir)

        // Re-discover existing cache keys from disk
        const tracksDir = path.resolve(this.#root, 'public', 'media', this.#mediaRelDir, albumDir, 'tracks', 'cache')
        const entries = await readdir(tracksDir).catch(() => [] as string[])
        const keys = new Set<string>()
        for (const entry of entries) {
          if (entry.startsWith('.')) continue
          keys.add(entry)
        }

        if (keys.size > 0) {
          this.#cacheKeysBySlug.set(slug, keys)
          await this.#regenerateCaches(slug)
        }

        this.#emit(job, { type: 'release-done', slug, message: `${slug} — OK` } satisfies JobEvent)
      } catch (err) {
        this.#emit(job, { type: 'release-error', slug, error: err instanceof Error ? err.message : 'Unknown error' } satisfies JobEvent)
      }
    }

    this.#emit(job, { type: 'all-done', message: `Regenerated ${index} release(s)` } satisfies JobEvent)
    job.done = true
    this.#emit(job, { type: 'done', filePath: '', filename: '' } satisfies JobEvent)
  }

  /** Run the manifest generation script and report progress */
  async #processRegenerateManifestJob(job: JobState) {
    this.#emit(job, { type: 'manifest-start' } satisfies JobEvent)
    try {
      await runRebuild()
      this.#emit(job, { type: 'manifest-done' } satisfies JobEvent)
    } catch (err) {
      this.#emit(job, { type: 'error', error: err instanceof Error ? err.message : 'Manifest generation failed' } satisfies JobEvent)
    }
    job.done = true
    this.#emit(job, { type: 'done', filePath: '', filename: '' } satisfies JobEvent)
  }

  #cleanupOldJobs() {
    const now = Date.now()
    for (const [id, job] of this.#jobs) {
      if (job.done) {
        const age = now - job.createdAt
        if (age > this.#jobTtl) {
          if (job.filePath) rm(job.filePath, { force: true }).catch(() => {})
          this.#jobs.delete(id)
        }
      }
    }
  }

  reloadRelease(slug: string) {
    this.#releaseBySlug.delete(slug)
    // bump cache version
    const existing = this.#cacheVersionBySlug.get(slug)
    if (existing) {
      existing.version++
      existing.mtime = Date.now()
    }
  }

  async #getCacheVersion(slug: string, albumDir: string): Promise<number> {
    const existing = this.#cacheVersionBySlug.get(slug)
    if (existing) return existing.version
    const versionFile = path.resolve(this.#root, 'public', 'media', this.#mediaRelDir, albumDir, '.cache-version')
    let version = 1
    if (await exists(versionFile)) {
      try {
        version = parseInt((await readFile(versionFile, 'utf8')).trim(), 10) || 1
      } catch { /* ok */ }
    }
    this.#cacheVersionBySlug.set(slug, { version, mtime: Date.now() })
    return version
  }

  async #bumpCacheVersion(slug: string, albumDir: string) {
    const existing = this.#cacheVersionBySlug.get(slug)
    const version = existing ? existing.version + 1 : 2
    const versionFile = path.resolve(this.#root, 'public', 'media', this.#mediaRelDir, albumDir, '.cache-version')
    await writeFile(versionFile, String(version), 'utf8')
    this.#cacheVersionBySlug.set(slug, { version, mtime: Date.now() })
  }

  #emit(job: JobState, event: JobEvent) {
    job.events.push(event)
    job.emitter.emit('event', event)
  }

  isValidFormat(value: string | null): value is AudioFormat {
    return typeof value === 'string' && (SUPPORTED_FORMATS as string[]).includes(value)
  }

  validateReleaseRequest(slug: string | null) {
    if (!slug || !SLUG_RE.test(slug)) throw new PublicRequestError(400, 'Invalid slug')
  }

  validateTrackRequest(slug: string | null, trackIndexRaw: string | null) {
    if (!slug || !SLUG_RE.test(slug) || !trackIndexRaw || !TRACK_INDEX_RE.test(trackIndexRaw)) {
      throw new PublicRequestError(400, 'Invalid slug or track')
    }
  }

  getReleaseOrThrow(slug: string | null) {
    if (!slug) throw new PublicRequestError(404, 'Release not found')
    const release = this.#releaseBySlug.get(slug)
    if (!release) throw new PublicRequestError(404, 'Release not found')
    return release
  }

  getTrackOrThrow(release: ManifestRelease, trackIndexRaw: string | null) {
    const trackIndex = Number(trackIndexRaw)
    const track = release.tracks.find((entry) => entry.index === trackIndex)
    if (!track) throw new PublicRequestError(404, 'Track not found')
    return track
  }

  getJob(id: string): JobState | undefined {
    return this.#jobs.get(id)
  }

  /** Start a background job that regenerates all cached formats for every release */
  async startRegenerateAllJob(): Promise<string> {
    const id = randomUUID()
    const emitter = new EventEmitter()
    const job: JobState = { id, slug: '', release: null as unknown as ManifestRelease, opts: null as unknown as DownloadOptions, trackIndex: null, emitter, done: false, events: [], createdAt: Date.now() }
    this.#jobs.set(id, job)

    this.#processRegenerateAllJob(job).catch((err) => {
      job.error = err instanceof Error ? err.message : 'Regeneration failed'
      job.done = true
      this.#emit(job, { type: 'error', error: job.error } satisfies JobEvent)
    })

    return id
  }

  /** Start a background job that regenerates the release manifest */
  async startRegenerateManifestJob(): Promise<string> {
    const id = randomUUID()
    const emitter = new EventEmitter()
    const job: JobState = { id, slug: '', release: null as unknown as ManifestRelease, opts: null as unknown as DownloadOptions, trackIndex: null, emitter, done: false, events: [], createdAt: Date.now() }
    this.#jobs.set(id, job)

    this.#processRegenerateManifestJob(job).catch((err) => {
      job.error = err instanceof Error ? err.message : 'Manifest regeneration failed'
      job.done = true
      this.#emit(job, { type: 'error', error: job.error } satisfies JobEvent)
    })

    return id
  }

  // Build the download job key for caching converted files + ZIP
  #downloadCacheKey(slug: string, albumDir: string, opts: DownloadOptions, cacheVersion: number): string {
    return `${cacheKeyFromOpts(opts)}_v${cacheVersion}`
  }

  #getCacheDir(albumDir: string, cacheKey: string): string {
    return path.resolve(this.#root, 'public', 'media', this.#mediaRelDir, albumDir, 'tracks', 'cache', cacheKey)
  }

  #stemForTrack(track: ManifestTrack): string {
    const candidate = track.previewUrl || track.sourceUrl || ''
    const sourceRelative = String(candidate).replace(/^\/+/, '')
    const sourceAbs = path.resolve(this.#root, 'public', sourceRelative)
    const ext = path.extname(sourceAbs).toLowerCase()
    return path.basename(sourceAbs, ext)
  }

  #sourceAbsForTrack(track: ManifestTrack): string | null {
    if (!track.sourceUrl) return null
    const sourceRelative = String(track.sourceUrl).replace(/^\/+/, '')
    return path.resolve(this.#root, 'public', sourceRelative)
  }

  #formatFileExt(fmt: AudioFormat): string {
    switch (fmt) {
      case 'wav': return '.wav'
      case 'flac': return '.flac'
      case 'ogg-opus': return '.opus'
      case 'ogg-vorbis': return '.ogg'
      case 'aiff': return '.aiff'
      case 'raw': return '.raw'
    }
  }

  #metadataForTrack(release: ManifestRelease, track: ManifestTrack): AudioMetadata {
    const artist = 'D7TUN6'
    const album = release.albumName || release.slug
    return {
      title: track.title,
      artist,
      album,
      trackNumber: track.index,
      date: release.releaseDate,
      genre: release.genre?.en,
    }
  }

  #coverAbsForRelease(release: ManifestRelease): string | null {
    if (!release.coverUrl) return null
    const coverAbs = path.resolve(this.#root, 'public', String(release.coverUrl).replace(/^\/+/, ''))
    return coverAbs
  }

  async startReleaseJob(slug: string, opts: DownloadOptions): Promise<string> {
    const release = this.getReleaseOrThrow(slug)
    if (!Array.isArray(release.tracks) || release.tracks.length === 0) {
      throw new PublicRequestError(400, 'No tracks in release')
    }

    const id = randomUUID()
    const emitter = new EventEmitter()

    const job: JobState = { id, slug, release, opts, trackIndex: null, emitter, done: false, events: [], createdAt: Date.now() }
    this.#jobs.set(id, job)

    // Start async work (don't await)
    this.#processReleaseJob(job).catch((err) => {
      job.error = err instanceof PublicRequestError ? err.message : (err instanceof Error ? err.message : 'Conversion failed')
      job.done = true
      this.#emit(job, { type: 'error', error: job.error } satisfies JobEvent)
    })

    return id
  }

  async startTrackJob(slug: string, trackIndex: number, opts: DownloadOptions): Promise<string> {
    const release = this.getReleaseOrThrow(slug)
    const track = this.getTrackOrThrow(release, String(trackIndex))

    const id = randomUUID()
    const emitter = new EventEmitter()
    const job: JobState = { id, slug, release, opts, trackIndex, emitter, done: false, events: [], createdAt: Date.now() }
    this.#jobs.set(id, job)

    this.#processTrackJob(job).catch((err) => {
      job.error = err instanceof PublicRequestError ? err.message : (err instanceof Error ? err.message : 'Conversion failed')
      job.done = true
      this.#emit(job, { type: 'error', error: job.error } satisfies JobEvent)
    })

    return id
  }

  async #processReleaseJob(job: JobState) {
    const { release, opts } = job
    const albumDir = release.sourceDirName ?? release.slug
    const cacheVersion = await this.#getCacheVersion(release.slug, albumDir)
    const cacheKey = this.#downloadCacheKey(release.slug, albumDir, opts, cacheVersion)
    const cacheDir = this.#getCacheDir(albumDir, cacheKey)
    const ext = this.#formatFileExt(opts.format)
    const extNoDot = ext.replace(/^\./, '')

    const zipFilename = `${release.slug}-${opts.format}.zip`
    const zipPath = path.join(cacheDir, zipFilename)

    // Check if ZIP already cached
    if (await exists(zipPath)) {
      job.filePath = zipPath
      job.filename = zipFilename
      job.done = true
      this.#emit(job, { type: 'done', filePath: zipPath, filename: zipFilename } satisfies JobEvent)
      return
    }

    // Emit meta
    this.#emit(job, {
      type: 'meta',
      trackCount: release.tracks.length,
      tracks: release.tracks.map((t) => ({ index: t.index, title: t.title })),
    } satisfies JobEvent)

    await mkdir(cacheDir, { recursive: true })

    // Track this cache key for background regeneration
    const keys = this.#cacheKeysBySlug.get(release.slug) || new Set()
    keys.add(cacheKey)
    this.#cacheKeysBySlug.set(release.slug, keys)

    const zip = new JSZip()
    let totalBytes = 0

    // Convert and add tracks
    for (const track of release.tracks) {
      const sourceAbs = this.#sourceAbsForTrack(track)
      if (!sourceAbs || !(await exists(sourceAbs))) {
        this.#emit(job, { type: 'convert-start', track: track.index, title: track.title } satisfies JobEvent)
        this.#emit(job, { type: 'error', error: `Source file for "${track.title}" not found` } satisfies JobEvent)
        continue
      }

      const stem = this.#stemForTrack(track)
      const cachedFile = path.join(cacheDir, `${stem}${ext}`)

      if (!(await exists(cachedFile))) {
        this.#emit(job, { type: 'convert-start', track: track.index, title: track.title } satisfies JobEvent)

        const meta = this.#metadataForTrack(release, track)
        const coverAbs = this.#coverAbsForRelease(release)
        const coverExists = coverAbs ? await exists(coverAbs) : false

        await convertAudioToFormatProgress(sourceAbs, cacheDir, stem, opts, (pct) => {
          this.#emit(job, { type: 'convert-progress', track: track.index, progress: pct } satisfies JobEvent)
        }, meta, coverExists ? coverAbs! : undefined)

        this.#emit(job, { type: 'convert-done', track: track.index } satisfies JobEvent)
      }

      zip.file(
        `tracks/${String(track.index).padStart(2, '0')} - ${track.title}.${extNoDot}`,
        createReadStream(cachedFile),
        { binary: true },
      )
      totalBytes += (await stat(cachedFile)).size
    }

    // Add cover
    if (release.coverUrl) {
      const coverAbs = path.resolve(this.#root, 'public', String(release.coverUrl).replace(/^\/+/, ''))
      try {
        if (await exists(coverAbs)) {
          zip.file(`cover${path.extname(coverAbs) || '.jpg'}`, createReadStream(coverAbs), { binary: true })
        }
      } catch { /* ok */ }
    }

    // Stream the ZIP straight to disk. Buffering a multi-gigabyte high-res
    // release in memory (generateAsync -> nodebuffer) tripped PM2's 1G limit.
    this.#emit(job, { type: 'zip-progress', progress: 0 } satisfies JobEvent)
    let written = 0
    let lastPct = 0
    const emitZipProgress = (progress: number) => {
      this.#emit(job, { type: 'zip-progress', progress } satisfies JobEvent)
    }
    const counter = new Transform({
      transform(chunk, _encoding, callback) {
        written += chunk.length
        if (totalBytes > 0) {
          const pct = Math.min(0.99, written / totalBytes)
          if (pct - lastPct >= 0.01) {
            lastPct = pct
            emitZipProgress(pct)
          }
        }
        callback(null, chunk)
      },
    })
    try {
      await pipeline(
        zip.generateNodeStream({
          type: 'nodebuffer',
          compression: 'DEFLATE',
          compressionOptions: { level: 3 },
          streamFiles: true,
        }),
        counter,
        createWriteStream(zipPath),
      )
    } catch (err) {
      await rm(zipPath, { force: true }).catch(() => {})
      throw err
    }
    this.#emit(job, { type: 'zip-progress', progress: 1 } satisfies JobEvent)

    job.filePath = zipPath
    job.filename = zipFilename
    job.done = true
    this.#emit(job, { type: 'done', filePath: zipPath, filename: zipFilename } satisfies JobEvent)
  }

  async #processTrackJob(job: JobState) {
    if (job.trackIndex == null) throw new Error('No track index for track job')
    const { release, opts, trackIndex } = job
    const albumDir = release.sourceDirName ?? release.slug
    const cacheVersion = await this.#getCacheVersion(release.slug, albumDir)
    const cacheKey = this.#downloadCacheKey(release.slug, albumDir, opts, cacheVersion)
    const cacheDir = this.#getCacheDir(albumDir, cacheKey)
    const ext = this.#formatFileExt(opts.format)

    const track = release.tracks.find((t) => t.index === trackIndex)
    if (!track) throw new PublicRequestError(404, 'Track not found')

    const sourceAbs = this.#sourceAbsForTrack(track)
    if (!sourceAbs) throw new PublicRequestError(404, 'Track source not found')

    const stem = this.#stemForTrack(track)
    const cachedFile = path.join(cacheDir, `${stem}${ext}`)

    // Track this cache key for background regeneration
    const keys = this.#cacheKeysBySlug.get(release.slug) || new Set()
    keys.add(cacheKey)
    this.#cacheKeysBySlug.set(release.slug, keys)

    if (!(await exists(cachedFile))) {
      const duration = await probeAudioDuration(sourceAbs).catch(() => 0)
      this.#emit(job, {
        type: 'meta',
        trackCount: 1,
        tracks: [{ index: track.index, title: track.title }],
      } satisfies JobEvent)

      this.#emit(job, { type: 'convert-start', track: track.index, title: track.title } satisfies JobEvent)

      const meta = this.#metadataForTrack(release, track)
      const coverAbs = this.#coverAbsForRelease(release)
      const coverExists = coverAbs ? await exists(coverAbs) : false

      await convertAudioToFormatProgress(sourceAbs, cacheDir, stem, opts, (pct) => {
        this.#emit(job, { type: 'convert-progress', track: track.index, progress: pct } satisfies JobEvent)
      }, meta, coverExists ? coverAbs! : undefined)

      this.#emit(job, { type: 'convert-done', track: track.index } satisfies JobEvent)
    }

    // Single track: serve the converted file directly without ZIP wrapper
    const fname = `${String(track.index).padStart(2, '0')} - ${track.title}${ext}`
    job.filePath = cachedFile
    job.filename = fname
    job.done = true
    this.#emit(job, { type: 'done', filePath: cachedFile, filename: fname } satisfies JobEvent)
  }
}
