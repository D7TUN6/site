import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, rm, access, rename } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'

const FFMPEG_CONCURRENCY = 8
let ffmpegActive = 0
const ffmpegQueue: Array<() => void> = []

function acquireFfmpegSlot(): Promise<void> {
  if (ffmpegActive < FFMPEG_CONCURRENCY) {
    ffmpegActive++
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    ffmpegQueue.push(() => {
      ffmpegActive++
      resolve()
    })
  })
}

function releaseFfmpegSlot() {
  ffmpegActive--
  if (ffmpegQueue.length > 0) {
    const next = ffmpegQueue.shift()!
    next()
  }
}

export async function existsNonEmpty(p: string): Promise<boolean> {
  try {
    const { stat } = await import('node:fs/promises')
    const info = await stat(p)
    return info.isFile() && info.size > 0
  } catch {
    return false
  }
}

export async function exists(p: string): Promise<boolean> {
  try { await access(p); return true } catch { return false }
}

export async function runFfmpegWithProgress(
  args: string[],
  onProgress?: (pct: number) => void
): Promise<void> {
  await acquireFfmpegSlot()
  try {
    await new Promise<void>((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', ...args])
      const err: Buffer[] = []
      let lastPct = -1
      ff.stdout.on('data', (c: Buffer) => {
        const text = c.toString('utf8')
        let outTimeUs = 0
        let durationUs = 0
        for (const line of text.split('\n')) {
          if (line.startsWith('out_time_us=')) outTimeUs = Number(line.split('=')[1]) || 0
          else if (line.startsWith('duration=')) durationUs = parseFloat(line.split('=')[1]) * 1_000_000 || 0
        }
        if (onProgress && durationUs > 0) {
          const pct = Math.min(1, outTimeUs / durationUs)
          // Throttle to ~5 updates per second
          if (pct - lastPct >= 0.01 || pct >= 1) {
            lastPct = pct
            onProgress(pct)
          }
        }
      })
      ff.stderr.on('data', (c) => err.push(Buffer.from(c)))
      ff.on('error', reject)
      ff.on('close', (code) => {
        if (code === 0) return resolve()
        reject(new Error(Buffer.concat(err).toString('utf8') || `ffmpeg exit ${code}`))
      })
    })
  } finally {
    releaseFfmpegSlot()
  }
}

export async function runFfmpeg(args: string[]): Promise<void> {
  await acquireFfmpegSlot()
  try {
    await new Promise<void>((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args])
      const err: Buffer[] = []
      ff.stderr.on('data', (c) => err.push(Buffer.from(c)))
      ff.on('error', reject)
      ff.on('close', (code) => {
        if (code === 0) return resolve()
        reject(new Error(Buffer.concat(err).toString('utf8') || `ffmpeg exit ${code}`))
      })
    })
  } finally {
    releaseFfmpegSlot()
  }
}

export async function probeAudioDuration(filePath: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const ff = spawn('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ])
    let out = ''
    const err: Buffer[] = []
    ff.stdout.on('data', (c) => out += String(c))
    ff.stderr.on('data', (c) => err.push(Buffer.from(c)))
    ff.on('error', reject)
    ff.on('close', (code) => {
      if (code === 0) resolve(parseFloat(out.trim()) || 0)
      else reject(new Error(Buffer.concat(err).toString('utf8') || `ffprobe exit ${code}`))
    })
  })
}

export const IMAGE_CONVERT_EXTS = new Set(['.jpg', '.jpeg', '.png', '.tiff', '.bmp'])

export async function processGalleryImage(src: string, destDir: string): Promise<{ webp: string; preview: string; avif: string }> {
  const ext = path.extname(src).toLowerCase()
  const base = path.basename(src, ext)
  const webpFilename = `${base}.webp`
  const avifFilename = `${base}.avif`
  const previewFilename = `${base}-preview.webp`

  const webpPath = path.join(destDir, webpFilename)
  const avifPath = path.join(destDir, avifFilename)
  const previewPath = path.join(destDir, previewFilename)

  if (IMAGE_CONVERT_EXTS.has(ext)) {
    await sharp(src).webp({ quality: 82 }).toFile(webpPath)
    await sharp(src).avif({ quality: 65 }).toFile(avifPath).catch(() => {})
    await rm(src, { force: true })
  } else if (ext === '.webp') {
    await sharp(src).avif({ quality: 65 }).toFile(avifPath).catch(() => {})
  }

  await sharp(webpPath || src)
    .resize(400)
    .webp({ quality: 70 })
    .toFile(previewPath)

  return { webp: webpFilename, preview: previewFilename, avif: avifFilename }
}

export async function processCoverImage(src: string, destDir: string): Promise<{ webp: string; preview: string }> {
  const ext = path.extname(src).toLowerCase()
  const base = path.basename(src, ext)
  const webpFilename = `${base}.webp`
  const previewFilename = `${base}-preview.webp`

  const webpPath = path.join(destDir, webpFilename)
  const previewPath = path.join(destDir, previewFilename)

  if (IMAGE_CONVERT_EXTS.has(ext)) {
    await sharp(src).webp({ quality: 85 }).toFile(webpPath)
    await rm(src, { force: true })
  }

  await sharp(webpPath || src)
    .resize(400)
    .webp({ quality: 70 })
    .toFile(previewPath)

  return { webp: webpFilename, preview: previewFilename }
}

export async function convertVideoToHls(src: string, destDir: string, filename: string): Promise<{ playlist: string; thumbnail: string }> {
  const stem = path.basename(filename, path.extname(filename))
  const hlsDir = path.join(destDir, 'hls')
  await mkdir(hlsDir, { recursive: true })

  const playlistPath = path.join(hlsDir, 'index.m3u8')
  const thumbnailPath = path.join(destDir, `${stem}-thumb.webp`)

  await runFfmpeg([
    '-y', '-i', src,
    '-vf', 'scale=-2:720',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
    '-c:a', 'aac', '-b:a', '128k',
    '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0',
    '-hls_segment_filename', path.join(hlsDir, 'segment_%03d.ts'),
    playlistPath,
  ])

  await runFfmpeg([
    '-y', '-i', src,
    '-vf', 'scale=640:-1',
    '-vframes', '1',
    thumbnailPath,
  ])

  await rm(src, { force: true })

  return { playlist: `hls/index.m3u8`, thumbnail: `${stem}-thumb.webp` }
}

export async function convertAudioToHls(src: string, destDir: string, filename: string, keepSource = true): Promise<{ playlist: string }> {
  const stem = path.basename(filename, path.extname(filename))
  const hlsDir = path.join(destDir, 'hls')
  await mkdir(hlsDir, { recursive: true })

  const playlistPath = path.join(hlsDir, 'index.m3u8')

  await runFfmpeg([
    '-y', '-i', src,
    '-c:a', 'aac', '-b:a', '128k',
    '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0',
    '-hls_segment_filename', path.join(hlsDir, 'segment_%03d.ts'),
    playlistPath,
  ])

  if (!keepSource) {
    await rm(src, { force: true })
  }

  return { playlist: `hls/index.m3u8` }
}

export async function generateVideoThumbnail(src: string, destDir: string, atSeconds?: number): Promise<string> {
  const ext = path.extname(src).toLowerCase()
  const base = path.basename(src, ext)
  const suffix = atSeconds != null ? `-thumb-${Math.round(atSeconds)}s` : '-thumb'
  const thumbFilename = `${base}${suffix}.webp`
  const thumbPath = path.join(destDir, thumbFilename)

  const args = ['-y', '-i', src, '-vf', 'scale=640:-1', '-vframes', '1']
  if (atSeconds != null) {
    args.splice(2, 0, '-ss', String(atSeconds))
  }
  args.push(thumbPath)

  await runFfmpeg(args)

  return thumbFilename
}

export async function generateVideoThumbnails(src: string, destDir: string): Promise<string[]> {
  const ext = path.extname(src).toLowerCase()
  const base = path.basename(src, ext)
  const thumbFilenames: string[] = []

  let duration = 0
  try {
    const output = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', src],
      { encoding: 'utf-8', timeout: 15000 }
    )
    duration = parseFloat(output.trim())
  } catch { /* ok */ }

  if (duration <= 0) duration = 30

  const positions = [0.1, 0.5, 0.9]
  for (const pct of positions) {
    const atSeconds = Math.round(duration * pct)
    const fname = `${base}-thumb-${Math.round(pct * 100)}pct.webp`
    const thumbPath = path.join(destDir, fname)
    try {
      await runFfmpeg([
        '-y', '-ss', String(atSeconds), '-i', src,
        '-vf', 'scale=640:-1',
        '-vframes', '1',
        thumbPath,
      ])
      thumbFilenames.push(fname)
    } catch { /* skip */ }
  }

  return thumbFilenames
}

export type AudioFormat = 'wav' | 'flac' | 'ogg-opus' | 'ogg-vorbis' | 'aiff' | 'raw'
export type AudioBitDepth = 8 | 16 | 24 | 32 | 64
export type AudioChannels = 1 | 2 | 4 | 8
export type AudioResampler = 'none' | 'sinc' | 'r8brain'
export type AudioBitrateMode = 'cbr' | 'vbr'

export type ConvertAudioOpts = {
  format: AudioFormat
  sampleRate: number
  bitDepth: AudioBitDepth
  channels: AudioChannels
  resampler: AudioResampler
  bitrateMode: AudioBitrateMode
  bitrate: number
}

export type AudioMetadata = {
  title?: string
  artist?: string
  album?: string
  trackNumber?: number
  date?: string
  genre?: string
}

function pcmCodec(depth: AudioBitDepth, le: boolean): string {
  if (depth === 8) return 'pcm_u8'
  if (depth === 16) return le ? 'pcm_s16le' : 'pcm_s16be'
  if (depth === 24) return le ? 'pcm_s24le' : 'pcm_s24be'
  if (depth === 32) return le ? 'pcm_s32le' : 'pcm_s32be'
  return le ? 'pcm_s64le' : 'pcm_s64be'
}

function formatFileExt(fmt: AudioFormat): string {
  switch (fmt) {
    case 'wav': return '.wav'
    case 'flac': return '.flac'
    case 'ogg-opus': return '.opus'
    case 'ogg-vorbis': return '.ogg'
    case 'aiff': return '.aiff'
    case 'raw': return '.raw'
  }
}

export function cacheKeyFromOpts(opts: ConvertAudioOpts): string {
  const str = `${opts.format}|${opts.sampleRate}|${opts.bitDepth}|${opts.channels}|${opts.resampler}|${opts.bitrateMode}|${opts.bitrate}`
  return createHash('sha256').update(str).digest('hex').slice(0, 10)
}

export async function convertAudioToFormat(src: string, destDir: string, stem: string, opts: ConvertAudioOpts): Promise<string> {
  return convertAudioToFormatProgress(src, destDir, stem, opts)
}

export async function convertAudioToFormatProgress(
  src: string, destDir: string, stem: string, opts: ConvertAudioOpts,
  onProgress?: (pct: number) => void,
  metadata?: AudioMetadata,
  coverArtPath?: string,
): Promise<string> {
  const ext = formatFileExt(opts.format)
  const outFile = `${stem}${ext}`
  const outPath = path.join(destDir, outFile)

  const audioFilters: string[] = []

  if (opts.resampler !== 'none') {
    const resamplerFlag = opts.resampler === 'sinc' ? 'resampler=soxr' : 'resampler=soxr:precision=28'
    audioFilters.push(`aresample=${opts.sampleRate}:${resamplerFlag}`)
  }

  const canEmbedCover = coverArtPath && (opts.format === 'flac' || opts.format === 'ogg-vorbis')
  const args: string[] = ['-y']

  // Add inputs: cover first (input 0) if embedding, then audio (input 0 or 1)
  if (canEmbedCover) {
    args.push('-i', coverArtPath)
  }
  args.push('-i', src, '-map_metadata', '-1', '-sn', '-dn')

  if (audioFilters.length > 0) {
    args.push('-af', audioFilters.join(','))
  }

  args.push('-ar', String(opts.sampleRate))
  args.push('-ac', String(opts.channels))

  switch (opts.format) {
    case 'wav':
      args.push('-vn', '-c:a', pcmCodec(opts.bitDepth, true), '-f', 'wav')
      break
    case 'flac': {
      const sampleFmt = opts.bitDepth <= 16 ? 's16' : 's32'
      args.push('-c:a', 'flac', '-sample_fmt', sampleFmt, '-compression_level', '5')
      break
    }
    case 'aiff':
      args.push('-vn', '-c:a', pcmCodec(opts.bitDepth, false), '-f', 'aiff')
      break
    case 'raw':
      args.push('-vn', '-f', pcmCodec(opts.bitDepth, true))
      break
    case 'ogg-opus':
      args.push('-vn', '-c:a', 'libopus', '-b:a', `${opts.bitrate}k`)
      args.push('-vbr', opts.bitrateMode === 'cbr' ? 'off' : 'on')
      break
    case 'ogg-vorbis':
      args.push('-c:a', 'libvorbis', '-b:a', `${opts.bitrate}k`)
      if (opts.bitrateMode === 'vbr') args.push('-qscale:a', '5')
      break
  }

  // Embed cover art for formats that support it (FLAC, OGG)
  if (canEmbedCover) {
    args.push('-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-disposition:v', 'attached_pic')
  }

  // Add metadata tags
  if (metadata) {
    if (metadata.title) args.push('-metadata', `title=${metadata.title}`)
    if (metadata.artist) args.push('-metadata', `artist=${metadata.artist}`)
    if (metadata.album) args.push('-metadata', `album=${metadata.album}`)
    if (metadata.trackNumber != null) args.push('-metadata', `track=${metadata.trackNumber}`)
    if (metadata.date) args.push('-metadata', `date=${metadata.date}`)
    if (metadata.genre) args.push('-metadata', `genre=${metadata.genre}`)
  }

  args.push(outPath)

  await mkdir(destDir, { recursive: true })
  await runFfmpegWithProgress(args, onProgress)

  return outFile
}

type RebuildListener = () => void | Promise<void>
const rebuildListeners = new Set<RebuildListener>()

/** Register a callback fired after every successful manifest rebuild. */
export function onRebuildComplete(listener: RebuildListener): () => void {
  rebuildListeners.add(listener)
  return () => rebuildListeners.delete(listener)
}

async function notifyRebuildComplete() {
  for (const listener of rebuildListeners) {
    try {
      await listener()
    } catch (err) {
      console.error('Rebuild listener failed:', err)
    }
  }
}

let rebuildTimeout: ReturnType<typeof setTimeout> | null = null
// Serialize generator runs: overlapping runs would race on the same temp file
// and could publish a manifest that still contains a just-deleted release.
let rebuildChain: Promise<void> = Promise.resolve()

function runManifestGenerator(env?: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    // Regenerate releases manifest (frontend fetches it at runtime via /api/releases/manifest).
    // The service may run under Bun, which does not have `node` on PATH. Use the
    // current runtime: Bun executes TS directly, Node needs the tsx loader.
    const isBun = typeof (process.versions as { bun?: string }).bun === 'string'
    const generatorArgs = isBun
      ? ['scripts/generate-releases.ts']
      : ['node_modules/tsx/dist/cli.mjs', 'scripts/generate-releases.ts']
    const generator = spawn(process.execPath, generatorArgs, {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...(env ?? {}) },
    })
    let output = ''
    generator.stdout.on('data', (c: Buffer) => { output += c.toString() })
    generator.stderr.on('data', (c: Buffer) => { output += c.toString() })
    generator.on('close', (code) => {
      if (code !== 0) reject(new Error(`Manifest generation failed: ${output}`))
      else resolve()
    })
    generator.on('error', reject)
  })
}

function enqueueRebuild(env?: Record<string, string>): Promise<void> {
  const next = rebuildChain.then(async () => {
    await runManifestGenerator(env)
    await notifyRebuildComplete()
  })
  // Keep the chain alive even when a run fails; the caller still sees the error.
  rebuildChain = next.catch(() => {})
  return next
}

export function spawnRebuild(env?: Record<string, string>) {
  if (rebuildTimeout) return // already scheduled
  rebuildTimeout = setTimeout(() => {
    rebuildTimeout = null
    enqueueRebuild(env)
      .then(() => console.log('Release manifest regenerated'))
      .catch((err) => console.error('Release manifest generation failed:', err))
  }, 2000) // 2 second debounce
}

/** Run manifest rebuild immediately and wait for completion */
export async function runRebuild(): Promise<void> {
  return enqueueRebuild()
}
