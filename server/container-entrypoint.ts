import { spawn, spawnSync } from 'node:child_process'
import { chownSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const role = process.argv[2] ?? 'web'

// Podman env files keep surrounding quotes verbatim; shell-sourced env files
// (the production .env) strip them. Normalise so URL values parse the same.
for (const key of Object.keys(process.env)) {
  const value = process.env[key]
  if (value && value.length >= 2) {
    const first = value[0]
    if ((first === '"' || first === "'") && value.endsWith(first)) {
      process.env[key] = value.slice(1, -1)
    }
  }
}

function secretEnv(file: string, envName: string): void {
  if (process.env[envName]) return
  try {
    process.env[envName] = readFileSync(file, 'utf8').trim()
  } catch {
    // Leave unset; the child process will surface the missing credential.
  }
}

function run(cmd: string, args: string[], cwd?: string, uid?: number, gid?: number): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: 'inherit',
      env: process.env,
      ...(uid !== undefined ? { uid } : {}),
      ...(gid !== undefined ? { gid } : {}),
    })
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.on(signal, () => {
        try {
          child.kill(signal)
        } catch {
          // Child already exited.
        }
      })
    }
    child.on('exit', (code) => resolve(code ?? 1))
  })
}

function seedGenerated(): void {
  const generatedDir = '/app/src/generated'
  const seedDir = '/app/generated-seed'
  mkdirSync(generatedDir, { recursive: true })
  if (!existsSync(join(generatedDir, 'release-manifest.json'))) {
    // The image build has no media library mounted, so generate the manifests
    // here against the runtime mounts when the volume is empty.
    for (const script of ['scripts/generate-releases.ts', 'scripts/generate-shop.ts']) {
      spawnSync(process.execPath, [script], { cwd: '/app', stdio: 'inherit', env: process.env })
    }
  }
  if (!existsSync(join(generatedDir, 'release-manifest.json')) && existsSync(seedDir)) {
    cpSync(seedDir, generatedDir, { recursive: true })
    return
  }
  // Existing installs may predate newer collections; fill in only the files
  // the mounted generated directory does not have yet.
  if (existsSync(seedDir)) {
    for (const name of readdirSync(seedDir)) {
      const dest = join(generatedDir, name)
      if (!existsSync(dest)) cpSync(join(seedDir, name), dest, { recursive: true })
    }
  }
}

function seedMedia(): void {
  const seedDir = '/app/media-seed'
  const mediaDir = '/app/public/media'
  if (!existsSync(seedDir)) return
  const copyMissing = (src: string, dest: string): void => {
    mkdirSync(dest, { recursive: true })
    for (const entry of readdirSync(src, { withFileTypes: true })) {
      const from = join(src, entry.name)
      const to = join(dest, entry.name)
      if (entry.isDirectory()) copyMissing(from, to)
      else if (!existsSync(to)) copyFileSync(from, to)
    }
  }
  copyMissing(seedDir, mediaDir)
}

// A playlist header with no #EXTINF entry makes liquidsoap's playlist parser
// fail its initial request and the source can stay stuck on the placeholder
// even after real entries are published. Treat that (and an empty body) as
// not ready instead of seeding it. voice_overlay is legitimately header-only
// when there are no spoken idents.
function radioPlaylistReady(name: string, body: string): boolean {
  if (!body.includes('#EXTM3U')) return false
  if (name === 'voice_overlay') return true
  return body.includes('#EXTINF')
}

const PLACEHOLDER_PLAYLIST_FALLBACK = [
  '#EXTM3U',
  '# fallback while the web allocation is starting',
  '#EXTINF:120,d7tun6 - night transmission 01',
  'annotate:title="night transmission 01",artist="d7tun6",album="",year="",cover="",track_key="sys:night-01",genre="ambient-drone":/app/public/media/radio/placeholder.wav',
].join('\n') + '\n'

// liquidsoap creates its playlist sources while evaluating liquidsoap.liq. If
// the state files do not exist yet (the web allocation may still be starting),
// those sources can stay stuck on their failed initial request. Wait for the
// site playlists and seed them before spawning liquidsoap.
async function seedRadioPlaylists(stateDir: string): Promise<void> {
  const base = `http://${process.env.PLAYLIST_HOST}:${process.env.PLAYLIST_PORT}/api/radio/playlist`
  const required = ['broadcast_cycle', 'placeholder', 'voice_overlay']
  const optional = ['sstv_day', 'sstv_night']
  const have = new Set<string>()
  const deadline = Date.now() + 120_000
  while (Date.now() < deadline && !required.every((name) => have.has(name))) {
    for (const name of [...required, ...optional]) {
      if (have.has(name)) continue
      try {
        const res = await fetch(`${base}/${name}.m3u8`, { signal: AbortSignal.timeout(5_000) })
        if (!res.ok) continue
        const body = await res.text()
        if (!radioPlaylistReady(name, body)) continue
        writeFileSync(join(stateDir, `${name}.m3u8`), body)
        have.add(name)
      } catch {
        // Web allocation not reachable yet; retry on the next pass.
      }
    }
    if (required.every((name) => have.has(name))) break
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
  for (const name of [...required, ...optional]) {
    if (have.has(name)) continue
    const dest = join(stateDir, `${name}.m3u8`)
    if (existsSync(dest)) continue
    // Seed a parseable loop for the main source when the web side never came
    // up; it is replaced atomically as soon as a real cycle is published.
    if (name === 'broadcast_cycle' || name === 'placeholder') {
      writeFileSync(dest, PLACEHOLDER_PLAYLIST_FALLBACK)
    } else if (name === 'voice_overlay') {
      writeFileSync(dest, '#EXTM3U\n')
    } else {
      writeFileSync(dest, '#EXTM3U\n')
    }
  }
}

function templateIcecast(): string {
  secretEnv('/run/secrets/icecast-source-password', 'ICE_SOURCE_PASSWORD')
  secretEnv('/run/secrets/icecast-relay-password', 'ICE_RELAY_PASSWORD')
  secretEnv('/run/secrets/icecast-admin-password', 'ICE_ADMIN_PASSWORD')
  mkdirSync('/tmp/icecast-state', { recursive: true })
  mkdirSync('/tmp/icecast-logs', { recursive: true })
  let xml = readFileSync('/app/radio/icecast.xml', 'utf8')
  xml = xml
    .replaceAll('${ICE_SOURCE_PASSWORD}', process.env.ICE_SOURCE_PASSWORD ?? '')
    .replaceAll('${ICE_RELAY_PASSWORD}', process.env.ICE_RELAY_PASSWORD ?? '')
    .replaceAll('${ICE_ADMIN_PASSWORD}', process.env.ICE_ADMIN_PASSWORD ?? '')
    .replaceAll('<basedir>/var/lib/icecast</basedir>', '<basedir>/tmp/icecast-state</basedir>')
    .replaceAll('<logdir>/var/log/icecast</logdir>', '<logdir>/tmp/icecast-logs</logdir>')
    .replaceAll('<webroot>/var/lib/icecast/webroot</webroot>', '<webroot>/usr/share/icecast2/web</webroot>')
    .replaceAll('<adminroot>/var/lib/icecast/adminroot</adminroot>', '<adminroot>/usr/share/icecast2/admin</adminroot>')
  const out = '/tmp/icecast.xml'
  writeFileSync(out, xml)
  return out
}

async function main(): Promise<void> {
  if (role === 'web') {
    mkdirSync('/data/db', { recursive: true })
    seedGenerated()
    seedMedia()
    process.exit(await run(process.execPath, ['server/index.ts'], '/app'))
  }
  if (role === 'worker') {
    mkdirSync('/data/db', { recursive: true })
    process.exit(await run(process.execPath, ['index.ts'], '/app/worker'))
  }
  if (role === 'icecast') {
    const config = templateIcecast()
    if (process.getuid?.() === 0) {
      // Icecast refuses to run as root. Drop to the distroless nonroot uid
      // after templating secrets and chowning the tmp dirs it writes to.
      for (const path of ['/tmp/icecast-state', '/tmp/icecast-logs', config]) {
        chownSync(path, 65532, 65532)
      }
      process.exit(await run('/usr/bin/icecast', ['-c', config], undefined, 65532, 65532))
    }
    process.exit(await run('/usr/bin/icecast', ['-c', config]))
  }
  if (role === 'liquidsoap') {
    process.env.RADIO_STATE_DIR ||= '/tmp/radio-state'
    mkdirSync(process.env.RADIO_STATE_DIR, { recursive: true })
    secretEnv('/run/secrets/icecast-source-password', 'ICECAST_SOURCE_PASSWORD')
    process.env.PLAYLIST_HOST ||= '127.0.0.1'
    process.env.PLAYLIST_PORT ||= '3001'
    process.env.ICECAST_HOST ||= '127.0.0.1'
    process.env.ICECAST_PORT ||= '8000'
    process.env.ICECAST_MOUNT ||= '/stream.ogg'
    process.env.ICECAST_SSTV_MOUNT ||= '/sstv.ogg'
    await seedRadioPlaylists(process.env.RADIO_STATE_DIR)
    process.exit(await run('/usr/bin/liquidsoap', ['/app/radio/liquidsoap.liq']))
  }
  console.error(`unknown role: ${role}`)
  process.exit(2)
}

await main()
