import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rm, access } from 'node:fs/promises'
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

async function runFfmpegWithProgress(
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

async function runFfmpeg(args: string[]): Promise<void> {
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

async function probeAudioDuration(filePath: string): Promise<number> {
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

export type AudioFormat = 'wav' | 'flac' | 'ogg-opus' | 'ogg-vorbis' | 'mp3' | 'aiff' | 'raw'
export type AudioBitDepth = 8 | 16 | 24 | 32 | 64
export type AudioChannels = 1 | 2 | 4 | 8
export type AudioResampler = 'sox' | 'soxr' | 'swr'
export type AudioDither =
  | 'none'
  | 'tpdf'
  | 'sloped-tpdf'
  | 'shibata'
  | 'lipshitz'
  | 'f-weighted'
  | 'modified-e-weighted'
  | 'improved-e-weighted'
  | 'gesemann'
  | 'low-shibata'
  | 'high-shibata'
export type AudioLimiterPeak = 0 | -1 | -2 | -3
export type AudioNormalize = 'standard' | 'off'
export type AudioBitrateMode = 'cbr' | 'vbr'

type ConvertAudioOpts = {
  format: AudioFormat
  sampleRate: number
  bitDepth: AudioBitDepth
  channels: AudioChannels
  resampler: AudioResampler
  bitrateMode: AudioBitrateMode
  bitrate: number
  resamplePrecision?: number
  intermediateRate?: number
  limiterPeak?: AudioLimiterPeak
  dither?: AudioDither
  flacCompression?: number
  normalize?: AudioNormalize
  preserveMetadata?: boolean
}

export type AudioMetadata = {
  title?: string
  artist?: string
  album?: string
  trackNumber?: number
  date?: string
  genre?: string
}

const CONVERT_DEFAULTS = {
  resampler: 'sox' as AudioResampler,
  resamplePrecision: 33,
  intermediateRate: 768000,
  limiterPeak: -1 as AudioLimiterPeak,
  dither: 'shibata' as AudioDither,
  flacCompression: 8,
  normalize: 'off' as AudioNormalize,
  preserveMetadata: true,
}

const RESAMPLERS = new Set<AudioResampler>(['sox', 'soxr', 'swr'])
const DITHERS = new Set<AudioDither>([
  'none', 'tpdf', 'sloped-tpdf', 'shibata', 'lipshitz', 'f-weighted',
  'modified-e-weighted', 'improved-e-weighted', 'gesemann', 'low-shibata', 'high-shibata',
])

type ResolvedConvertOpts = ConvertAudioOpts & {
  resampler: AudioResampler
  resamplePrecision: number
  intermediateRate: number
  limiterPeak: AudioLimiterPeak
  dither: AudioDither
  flacCompression: number
  normalize: AudioNormalize
  preserveMetadata: boolean
}

export function resolveConvertOpts(opts: ConvertAudioOpts): ResolvedConvertOpts {
  const precisionRaw = Number.isFinite(opts.resamplePrecision) ? Math.round(opts.resamplePrecision as number) : CONVERT_DEFAULTS.resamplePrecision
  const rateRaw = Number.isFinite(opts.intermediateRate) ? Math.round(opts.intermediateRate as number) : CONVERT_DEFAULTS.intermediateRate
  const flacRaw = Number.isFinite(opts.flacCompression) ? Math.round(opts.flacCompression as number) : CONVERT_DEFAULTS.flacCompression
  const limiter = opts.limiterPeak
  const limiterPeak: AudioLimiterPeak = limiter === 0 || limiter === -1 || limiter === -2 || limiter === -3
    ? limiter
    : CONVERT_DEFAULTS.limiterPeak
  const depth = Number(opts.bitDepth)
  const bitDepth = (depth === 8 || depth === 16 || depth === 24 || depth === 32 || depth === 64 ? depth : 24) as AudioBitDepth
  const channelCount = Number(opts.channels)
  const channels = (channelCount === 1 || channelCount === 2 || channelCount === 4 || channelCount === 8 ? channelCount : 2) as AudioChannels
  const rate = Number(opts.sampleRate)
  const sampleRate = Number.isFinite(rate) ? Math.min(768000, Math.max(8000, Math.round(rate))) : 48000
  return {
    ...opts,
    sampleRate,
    bitDepth,
    channels,
    resampler: opts.resampler && RESAMPLERS.has(opts.resampler) ? opts.resampler : CONVERT_DEFAULTS.resampler,
    resamplePrecision: Math.min(33, Math.max(15, precisionRaw)),
    intermediateRate: Math.min(1536000, Math.max(8000, rateRaw)),
    limiterPeak,
    dither: opts.dither && DITHERS.has(opts.dither) ? opts.dither : CONVERT_DEFAULTS.dither,
    flacCompression: Math.min(8, Math.max(0, flacRaw)),
    normalize: opts.normalize === 'standard' ? 'standard' : 'off',
    preserveMetadata: opts.preserveMetadata !== false,
  }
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
    case 'mp3': return '.mp3'
    case 'aiff': return '.aiff'
    case 'raw': return '.raw'
  }
}

function isLosslessFormat(fmt: AudioFormat): boolean {
  return fmt === 'wav' || fmt === 'flac' || fmt === 'aiff' || fmt === 'raw'
}

export function cacheKeyFromOpts(opts: ConvertAudioOpts): string {
  const o = resolveConvertOpts(opts)
  const str = [
    o.format, o.sampleRate, o.bitDepth, o.channels, o.resampler, o.bitrateMode, o.bitrate,
    o.resamplePrecision, o.intermediateRate, o.limiterPeak, o.dither, o.flacCompression,
    o.normalize, o.preserveMetadata ? 1 : 0,
  ].join('|')
  return createHash('sha256').update(str).digest('hex').slice(0, 10)
}

function soxDitherEffect(dither: AudioDither): string[] {
  switch (dither) {
    case 'none': return []
    case 'tpdf': return ['dither']
    case 'sloped-tpdf': return ['dither', '-S']
    case 'shibata': return ['dither', '-s']
    case 'lipshitz':
    case 'f-weighted':
    case 'modified-e-weighted':
    case 'improved-e-weighted':
    case 'gesemann':
    case 'low-shibata':
    case 'high-shibata':
      return ['dither', '-f', dither]
  }
}

function buildFilterChain(opts: ResolvedConvertOpts, stageRate: number): string {
  const filters: string[] = []
  if (opts.normalize === 'standard') filters.push('loudnorm=I=-14:TP=-1.5:LRA=11')
  if (opts.resampler === 'swr') filters.push(`aresample=${stageRate}:resampler=swr`)
  else filters.push(`aresample=${stageRate}:resampler=soxr:precision=${opts.resamplePrecision}`)
  filters.push(`alimiter=limit=${opts.limiterPeak}dB:level=disabled`)
  return filters.join(',')
}

function runFfmpegToSox(
  ffmpegArgs: string[],
  soxArgs: string[],
  onProgress?: (pct: number) => void,
  durationSec = 0,
): Promise<void> {
  return acquireFfmpegSlot().then(() => new Promise<void>((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:2', ...ffmpegArgs])
    const sx = spawn('sox', ['-V1', ...soxArgs])
    let settled = false
    let ffDone = false
    let sxDone = false
    let lastPct = -1
    let lineBuf = ''
    const ffErr: string[] = []
    const sxErr: Buffer[] = []

    const cleanup = () => {
      try { ff.kill() } catch { /* already exited */ }
      try { sx.kill() } catch { /* already exited */ }
      releaseFfmpegSlot()
    }
    const finish = () => {
      if (settled) return
      if (ffDone && sxDone) {
        settled = true
        releaseFfmpegSlot()
        resolve()
      }
    }
    const fail = (err: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    const progressKeys = /^(out_time_us|out_time_ms|out_time|total_size|frame|fps|stream_\d+_\d+|bitrate|speed|progress|dup_frames|drop_frames|out_time_us)=/
    ff.stderr.on('data', (chunk: Buffer) => {
      lineBuf += chunk.toString('utf8')
      let nl = lineBuf.indexOf('\n')
      while (nl >= 0) {
        const line = lineBuf.slice(0, nl).trim()
        lineBuf = lineBuf.slice(nl + 1)
        if (progressKeys.test(line)) {
          if (line.startsWith('out_time_us=') && onProgress && durationSec > 0) {
            const us = Number(line.slice('out_time_us='.length)) || 0
            const pct = Math.max(0, Math.min(1, us / (durationSec * 1_000_000)))
            if (pct - lastPct >= 0.01 || pct >= 1) {
              lastPct = pct
              onProgress(pct)
            }
          }
        } else if (line) {
          ffErr.push(line)
        }
        nl = lineBuf.indexOf('\n')
      }
    })
    sx.stderr.on('data', (chunk: Buffer) => sxErr.push(Buffer.from(chunk)))
    ff.on('error', (err) => fail(err))
    sx.on('error', (err) => fail(err))
    ff.stdout.on('error', () => { /* downstream failure is reported by sox */ })
    sx.stdin.on('error', () => { /* upstream failure is reported by ffmpeg */ })
    ff.stdout.pipe(sx.stdin)

    ff.on('close', (code) => {
      if (code !== 0) {
        const detail = ffErr.join('\n').trim()
        fail(new Error(detail || `ffmpeg exit ${code}`))
        return
      }
      ffDone = true
      finish()
    })
    sx.on('close', (code) => {
      if (code !== 0) {
        const detail = Buffer.concat(sxErr).toString('utf8').trim()
        fail(new Error(detail || `sox exit ${code}`))
        return
      }
      sxDone = true
      finish()
    })
  }))
}

function buildEncodeArgs(
  audioInput: string,
  originalSrc: string,
  opts: ResolvedConvertOpts,
  outPath: string,
  metadata?: AudioMetadata,
  coverArtPath?: string,
): string[] {
  const args: string[] = ['-y']
  args.push('-i', audioInput)
  const preserve = opts.preserveMetadata
  if (preserve) args.push('-i', originalSrc)
  const canEmbedCover = preserve && !!coverArtPath && opts.format === 'flac'
  if (canEmbedCover) args.push('-i', coverArtPath!)
  const coverIndex = canEmbedCover ? (preserve ? 2 : 1) : -1

  args.push('-map', '0:a')
  if (coverIndex >= 0) {
    args.push('-map', `${coverIndex}:v`, '-c:v', 'copy', '-disposition:v', 'attached_pic')
  } else {
    args.push('-vn')
  }
  if (preserve) args.push('-map_metadata', '1')
  else args.push('-map_metadata', '-1')
  args.push('-map_chapters', '-1', '-sn', '-dn')

  args.push('-ar', String(opts.sampleRate), '-ac', String(opts.channels))

  switch (opts.format) {
    case 'wav':
      args.push('-c:a', pcmCodec(opts.bitDepth, true), '-f', 'wav')
      break
    case 'flac':
      args.push('-c:a', 'flac', '-compression_level', String(opts.flacCompression))
      break
    case 'aiff':
      args.push('-c:a', pcmCodec(opts.bitDepth, false), '-f', 'aiff')
      break
    case 'raw':
      args.push('-f', pcmCodec(opts.bitDepth, true))
      break
    case 'ogg-opus':
      args.push('-c:a', 'libopus', '-b:a', `${opts.bitrate}k`, '-vbr', opts.bitrateMode === 'cbr' ? 'off' : 'on')
      break
    case 'ogg-vorbis':
      args.push('-c:a', 'libvorbis', '-b:a', `${opts.bitrate}k`)
      if (opts.bitrateMode === 'vbr') args.push('-qscale:a', '5')
      break
    case 'mp3':
      args.push('-c:a', 'libmp3lame')
      if (opts.bitrateMode === 'cbr') args.push('-b:a', `${opts.bitrate}k`)
      else args.push('-q:a', '0')
      break
  }

  if (preserve && metadata) {
    if (metadata.title) args.push('-metadata', `title=${metadata.title}`)
    if (metadata.artist) args.push('-metadata', `artist=${metadata.artist}`)
    if (metadata.album) args.push('-metadata', `album=${metadata.album}`)
    if (metadata.trackNumber != null) args.push('-metadata', `track=${metadata.trackNumber}`)
    if (metadata.date) args.push('-metadata', `date=${metadata.date}`)
    if (metadata.genre) args.push('-metadata', `genre=${metadata.genre}`)
  }

  args.push(outPath)
  return args
}

async function convertDirect(
  src: string, outPath: string, opts: ResolvedConvertOpts,
  onProgress?: (pct: number) => void,
  metadata?: AudioMetadata, coverArtPath?: string,
): Promise<void> {
  const filters = buildFilterChain(opts, opts.sampleRate)
  const args: string[] = ['-y']
  const preserve = opts.preserveMetadata
  const canEmbedCover = preserve && !!coverArtPath && opts.format === 'flac'
  let coverIndex = -1
  let srcIndex = 0
  if (canEmbedCover) {
    args.push('-i', coverArtPath!)
    coverIndex = 0
    srcIndex = 1
  }
  args.push('-i', src)
  args.push('-map', `${srcIndex}:a`, '-map_metadata', preserve ? String(srcIndex) : '-1')
  if (coverIndex >= 0) args.push('-map', `${coverIndex}:v`, '-c:v', 'copy', '-disposition:v', 'attached_pic')
  else args.push('-vn')
  args.push('-map_chapters', '-1', '-sn', '-dn')
  args.push('-af', filters)
  args.push('-ar', String(opts.sampleRate), '-ac', String(opts.channels))

  switch (opts.format) {
    case 'wav':
      args.push('-c:a', pcmCodec(opts.bitDepth, true), '-f', 'wav')
      break
    case 'flac':
      args.push('-c:a', 'flac', '-compression_level', String(opts.flacCompression))
      break
    case 'aiff':
      args.push('-c:a', pcmCodec(opts.bitDepth, false), '-f', 'aiff')
      break
    case 'raw':
      args.push('-f', pcmCodec(opts.bitDepth, true))
      break
    case 'ogg-opus':
      args.push('-c:a', 'libopus', '-b:a', `${opts.bitrate}k`, '-vbr', opts.bitrateMode === 'cbr' ? 'off' : 'on')
      break
    case 'ogg-vorbis':
      args.push('-c:a', 'libvorbis', '-b:a', `${opts.bitrate}k`)
      if (opts.bitrateMode === 'vbr') args.push('-qscale:a', '5')
      break
    case 'mp3':
      args.push('-c:a', 'libmp3lame')
      if (opts.bitrateMode === 'cbr') args.push('-b:a', `${opts.bitrate}k`)
      else args.push('-q:a', '0')
      break
  }
  if (preserve && metadata) {
    if (metadata.title) args.push('-metadata', `title=${metadata.title}`)
    if (metadata.artist) args.push('-metadata', `artist=${metadata.artist}`)
    if (metadata.album) args.push('-metadata', `album=${metadata.album}`)
    if (metadata.trackNumber != null) args.push('-metadata', `track=${metadata.trackNumber}`)
    if (metadata.date) args.push('-metadata', `date=${metadata.date}`)
    if (metadata.genre) args.push('-metadata', `genre=${metadata.genre}`)
  }
  args.push(outPath)
  await runFfmpegWithProgress(args, onProgress)
}

export async function convertAudioToFormatProgress(
  src: string, destDir: string, stem: string, rawOpts: ConvertAudioOpts,
  onProgress?: (pct: number) => void,
  metadata?: AudioMetadata,
  coverArtPath?: string,
): Promise<string> {
  const opts = resolveConvertOpts(rawOpts)
  const ext = formatFileExt(opts.format)
  const outFile = `${stem}${ext}`
  const outPath = path.join(destDir, outFile)
  await mkdir(destDir, { recursive: true })

  if (opts.bitDepth === 64) {
    await convertDirect(src, outPath, opts, onProgress, metadata, coverArtPath)
    return outFile
  }

  const targetDuration = await probeAudioDuration(src).catch(() => 0)
  const stageRate = opts.resampler === 'sox' ? opts.intermediateRate : opts.sampleRate
  const filters = buildFilterChain(opts, stageRate)
  const tmpWav = path.join(destDir, `.convert-${stem}-${randomUUID()}.wav`)

  const lossless = isLosslessFormat(opts.format)
  const soxBits = lossless ? Math.min(32, Math.max(8, opts.bitDepth)) : 32
  const soxArgs = [
    '-t', 's32', '-r', String(stageRate), '-c', String(opts.channels), '-',
    '-b', String(soxBits), tmpWav,
  ]
  if (opts.resampler === 'sox') {
    soxArgs.push('rate', '-v', '-I', '-b', '99.7', String(opts.sampleRate))
  }
  if (lossless && opts.dither !== 'none') {
    soxArgs.push(...soxDitherEffect(opts.dither))
  }

  const ffmpegStage1 = [
    '-y', '-i', src, '-vn', '-sn', '-dn',
    '-af', filters,
    '-ar', String(stageRate), '-ac', String(opts.channels),
    '-f', 's32le', '-acodec', 'pcm_s32le', '-',
  ]

  try {
    await runFfmpegToSox(
      ffmpegStage1,
      soxArgs,
      onProgress && targetDuration > 0 ? (pct) => onProgress(pct * 0.85) : undefined,
      targetDuration,
    )
    const encodeArgs = buildEncodeArgs(tmpWav, src, opts, outPath, metadata, coverArtPath)
    await runFfmpegWithProgress(
      encodeArgs,
      onProgress ? (pct) => onProgress(0.85 + pct * 0.15) : undefined,
    )
  } finally {
    await rm(tmpWav, { force: true }).catch(() => {})
  }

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
const pendingRebuildEnvs = new Map<string, Record<string, string> | undefined>()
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
  const key = env ? `${env.MUSIC_ROOT ?? ''}|${env.RELEASE_MANIFEST_OUT ?? ''}` : 'all'
  pendingRebuildEnvs.set(key, env)
  if (rebuildTimeout) return
  rebuildTimeout = setTimeout(() => {
    rebuildTimeout = null
    const batch = [...pendingRebuildEnvs.values()]
    pendingRebuildEnvs.clear()
    for (const pendingEnv of batch) {
      enqueueRebuild(pendingEnv)
        .then(() => console.log('Release manifest regenerated'))
        .catch((err) => console.error('Release manifest generation failed:', err))
    }
  }, 2000)
}

/** Run manifest rebuild immediately and wait for completion */
export async function runRebuild(): Promise<void> {
  return enqueueRebuild()
}
