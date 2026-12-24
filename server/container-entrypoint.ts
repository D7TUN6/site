import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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

function run(cmd: string, args: string[], cwd?: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: 'inherit', env: process.env })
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
    process.exit(await run(process.execPath, ['server/index.ts'], '/app'))
  }
  if (role === 'worker') {
    mkdirSync('/data/db', { recursive: true })
    process.exit(await run(process.execPath, ['index.ts'], '/app/worker'))
  }
  if (role === 'icecast') {
    process.exit(await run('/usr/bin/icecast', ['-c', templateIcecast()]))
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
    process.exit(await run('/usr/bin/liquidsoap', ['/app/radio/liquidsoap.liq']))
  }
  console.error(`unknown role: ${role}`)
  process.exit(2)
}

await main()
