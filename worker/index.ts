import { createClient, commandOptions } from 'redis'
import { spawn } from 'node:child_process'
import { mkdir, rm, readFile, writeFile, rename } from 'node:fs/promises'
import { createWriteStream, existsSync } from 'node:fs'
import path from 'node:path'
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { pipeline } from 'node:stream/promises'
import JSZip from 'jszip'

// ---- env ----
const REDIS_URL = process.env.REDIS_URL || ''
const R2_ENDPOINT = process.env.R2_ENDPOINT || ''
const R2_BUCKET = process.env.R2_BUCKET || ''
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID || ''
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY || ''
const WORKER_ID = process.env.WORKER_ID || `worker-${crypto.randomUUID().slice(0, 8)}`

if (!REDIS_URL) { console.error('missing REDIS_URL'); process.exit(1) }

// ---- s3 client ----
const s3 = new S3Client({
  region: 'auto', endpoint: R2_ENDPOINT,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
})

async function s3Download(key: string, dest: string) {
  const cmd = new GetObjectCommand({ Bucket: R2_BUCKET, Key: key })
  const resp = await s3.send(cmd)
  const ws = createWriteStream(dest)
  await pipeline(resp.Body as any, ws)
}

async function s3Upload(key: string, filePath: string, contentType: string) {
  const body = await readFile(filePath)
  await s3.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ContentType: contentType }))
}

// ---- ffmpeg helpers ----
const MAX_CONCURRENT = 4
let active = 0
const queue: Array<() => void> = []

async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return }
  await new Promise<void>((r) => queue.push(() => { active++; r() }))
}
function release() {
  active--
  queue.shift()?.()
}

function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...args])
    const err: Buffer[] = []
    ff.stderr.on('data', (c) => err.push(Buffer.from(c)))
    ff.on('error', reject)
    ff.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(Buffer.concat(err).toString('utf8') || `ffmpeg exit ${code}`))
    })
  })
}

function probeDuration(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const ff = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath])
    let out = ''
    ff.stdout.on('data', (c) => out += String(c))
    ff.on('close', () => resolve(parseFloat(out.trim()) || 0))
  })
}

// ---- job handlers ----

async function handleAudioHls(job: any) {
  const { slug, trackIndex, sourceKey } = job
  console.log(`[${WORKER_ID}] hls: ${slug} track ${trackIndex}`)

  const tmpDir = `/tmp/worker/${slug}/${trackIndex}`
  await mkdir(tmpDir, { recursive: true })

  const srcName = sourceKey.split('/').pop() || 'source'
  const srcPath = path.join(tmpDir, srcName)
  await s3Download(sourceKey, srcPath)

  const ext = path.extname(srcName)
  const stem = path.basename(srcName, ext)
  const hlsDir = path.join(tmpDir, 'hls')
  await mkdir(hlsDir, { recursive: true })

  await acquire()
  try {
    await ffmpeg([
      '-y', '-i', srcPath,
      '-c:a', 'aac', '-b:a', '128k',
      '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0',
      '-hls_segment_filename', path.join(hlsDir, 'segment_%03d.ts'),
      path.join(hlsDir, 'index.m3u8'),
    ])
  } finally { release() }

  // upload hls segments
  const { readdir } = await import('node:fs/promises')
  const hlsFiles = await readdir(hlsDir)
  for (const f of hlsFiles) {
    const key = `media/music/${slug}/tracks/stream/${stem}/${f}`
    await s3Upload(key, path.join(hlsDir, f), f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t')
  }

  // clean up
  await rm(tmpDir, { recursive: true, force: true })
  console.log(`[${WORKER_ID}] hls done: ${slug} track ${trackIndex}`)
}

async function handleVideoHls(job: any) {
  const { slug, sourceKey, filename } = job
  console.log(`[${WORKER_ID}] video hls: ${slug}`)

  const tmpDir = `/tmp/worker/video/${slug}`
  await mkdir(tmpDir, { recursive: true })

  const srcPath = path.join(tmpDir, filename)
  await s3Download(sourceKey, srcPath)

  const hlsDir = path.join(tmpDir, 'hls')
  await mkdir(hlsDir, { recursive: true })

  await acquire()
  try {
    await ffmpeg([
      '-y', '-i', srcPath,
      '-vf', 'scale=-2:720',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
      '-c:a', 'aac', '-b:a', '128k',
      '-f', 'hls', '-hls_time', '6', '-hls_list_size', '0',
      '-hls_segment_filename', path.join(hlsDir, 'segment_%03d.ts'),
      path.join(hlsDir, 'index.m3u8'),
    ])

    // thumbnail
    await ffmpeg([
      '-y', '-i', srcPath,
      '-vf', 'scale=640:-1', '-vframes', '1',
      path.join(hlsDir, 'thumb.webp'),
    ])
  } finally { release() }

  const { readdir } = await import('node:fs/promises')
  const files = await readdir(hlsDir)
  for (const f of files) {
    const key = `media/video/${slug}/videos/${f}`
    await s3Upload(key, path.join(hlsDir, f),
      f.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' :
      f.endsWith('.webp') ? 'image/webp' : 'video/mp2t')
  }

  await rm(tmpDir, { recursive: true, force: true })
  console.log(`[${WORKER_ID}] video hls done: ${slug}`)
}

async function handleRadioRegenerate() {
  console.log(`[${WORKER_ID}] radio regenerate`)

  const redis = createClient({ url: REDIS_URL })
  await redis.connect()

  const manifestRaw = await redis.get('v1:manifest')
  if (!manifestRaw) { await redis.disconnect(); return }
  const manifest = JSON.parse(manifestRaw)

  const tmpDir = `/tmp/worker/radio-${Date.now()}`
  await mkdir(tmpDir, { recursive: true })

  const sourceFiles: string[] = []
  const trackInfos: Array<{ name: string; album: string; coverUrl: string }> = []

  for (const release of (manifest.releases || [])) {
    const sorted = [...(release.tracks || [])].sort((a: any, b: any) => (a.index || 0) - (b.index || 0))
    for (const track of sorted) {
      if (!track.sourceUrl) continue
      const key = track.sourceUrl.replace(/^\/+/, '').replace(/^media\//, 'media/')
      const localPath = path.join(tmpDir, `${release.slug}-${track.index}.${track.sourceUrl.split('.').pop() || 'wav'}`)
      try {
        await s3Download(key, localPath)
        sourceFiles.push(localPath)
        trackInfos.push({ name: track.title, album: release.albumName || '', coverUrl: release.coverPreviewUrl || release.coverUrl || '' })
      } catch (e) {
        console.error(`  skip ${key}: ${e}`)
      }
    }
  }

  if (sourceFiles.length === 0) { await rm(tmpDir, { recursive: true, force: true }); await redis.disconnect(); return }

  // shuffle
  for (let i = sourceFiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [sourceFiles[i], sourceFiles[j]] = [sourceFiles[j], sourceFiles[i]]
    ;[trackInfos[i], trackInfos[j]] = [trackInfos[j], trackInfos[i]]
  }

  const segmentsDir = path.join(tmpDir, 'segments')
  await mkdir(segmentsDir, { recursive: true })

  const n = sourceFiles.length
  const filterParts = sourceFiles.map((_, i) => `[${i}:a]aformat=sample_fmts=s16:sample_rates=44100:channel_layouts=stereo[a${i}]`)
  const concatInputs = sourceFiles.map((_, i) => `[a${i}]`).join('')
  const inputs = sourceFiles.flatMap((f) => ['-i', f])

  await acquire()
  try {
    await ffmpeg([
      '-y', ...inputs,
      '-filter_complex', `${filterParts.join(';')};${concatInputs}concat=n=${n}:v=0:a=1[a]`,
      '-map', '[a]',
      '-c:a', 'aac', '-b:a', '128k',
      '-f', 'hls', '-hls_time', '10', '-hls_list_size', '0',
      '-hls_segment_filename', path.join(segmentsDir, 'segment_%03d.ts'),
      path.join(tmpDir, 'stream.m3u8'),
    ])
  } finally { release() }

  // probe durations
  const durations = await Promise.all(sourceFiles.map((f) => probeDuration(f)))
  const timeline: any[] = []
  let offset = 0
  for (let i = 0; i < trackInfos.length; i++) {
    const d = durations[i] || 0
    timeline.push({
      title: trackInfos[i].name, album: trackInfos[i].album,
      artist: 'D7TUN6', coverUrl: trackInfos[i].coverUrl,
      duration: d, startOffset: offset,
    })
    offset += d
  }

  // upload to s3
  const segFiles = await import('node:fs/promises').then(m => m.readdir(segmentsDir))
  for (const f of segFiles) {
    await s3Upload(`media/radio/segments/${f}`, path.join(segmentsDir, f), 'video/mp2t')
  }
  await s3Upload('media/radio/stream.m3u8', path.join(tmpDir, 'stream.m3u8'), 'application/vnd.apple.mpegurl')

  const catalog = { tracks: trackInfos.map((t) => t.name), count: trackInfos.length, generatedAt: new Date().toISOString(), totalDuration: offset, regeneratedAtEpoch: Date.now(), timeline }
  const catalogPath = path.join(tmpDir, '.catalog.json')
  await writeFile(catalogPath, JSON.stringify(catalog))
  await s3Upload('media/radio/.catalog.json', catalogPath, 'application/json')

  // update redis catalog
  await redis.set('v1:radio:catalog', JSON.stringify(catalog))

  await rm(tmpDir, { recursive: true, force: true })
  await redis.disconnect()
  console.log(`[${WORKER_ID}] radio regenerate done: ${trackInfos.length} tracks`)
}

async function handleRebuildFrontend(job: any) {
  console.log(`[${WORKER_ID}] rebuild frontend:`, job)
  // trigger webhook on cloudflare pages / vercel
  const webhookUrl = process.env.REBUILD_WEBHOOK_URL
  if (webhookUrl) {
    try {
      const resp = await fetch(webhookUrl, { method: 'POST' })
      console.log(`[${WORKER_ID}] rebuild webhook: ${resp.status}`)
    } catch (e) {
      console.error(`[${WORKER_ID}] rebuild webhook failed:`, e)
    }
  }
}

// ---- main loop ----
async function main() {
  console.log(`[${WORKER_ID}] starting worker`)

  const redis = createClient({ url: REDIS_URL })
  await redis.connect()

  const queues = ['audio-hls', 'video-hls', 'radio-regenerate', 'rebuild-frontend']

  for (const q of queues) {
    try {
      await redis.sendCommand(['XGROUP', 'CREATE', `v1:queue:${q}`, `worker-${q}`, '$', 'MKSTREAM'])
    } catch (e: any) {
      if (!e.message?.includes('BUSYGROUP')) console.error(`group setup ${q}:`, e.message)
    }
  }

  const handlers: Record<string, (job: any) => Promise<void>> = {
    'audio-hls': handleAudioHls,
    'video-hls': handleVideoHls,
    'radio-regenerate': handleRadioRegenerate,
    'rebuild-frontend': handleRebuildFrontend,
  }

  console.log(`[${WORKER_ID}] listening on queues: ${queues.join(', ')}`)

  while (true) {
    for (const q of queues) {
      try {
        const result = await redis.xReadGroup(
          commandOptions({ isolated: true }),
          `worker-${q}`, WORKER_ID,
          [{ key: `v1:queue:${q}`, id: '>' }],
          { COUNT: 1, BLOCK: 1000 },
        )
        if (!result || result.length === 0) continue

        for (const stream of result) {
          for (const message of stream.messages) {
            const payload = JSON.parse(message.message.payload as string)
            console.log(`[${WORKER_ID}] processing ${q}:`, payload)
            try {
              await handlers[q](payload)
              await redis.xAck(`v1:queue:${q}`, `worker-${q}`, message.id)
            } catch (e) {
              console.error(`[${WORKER_ID}] failed ${q}:`, e)
              // still ack to avoid poison pill loop
              await redis.xAck(`v1:queue:${q}`, `worker-${q}`, message.id)
            }
          }
        }
      } catch (e: any) {
        if (!e.message?.includes('NOSCRIPT') && !e.message?.includes('NOGROUP')) {
          console.error(`[${WORKER_ID}] read error ${q}:`, e.message)
        }
      }
    }
  }
}

main().catch((e) => { console.error('worker fatal:', e); process.exit(1) })
