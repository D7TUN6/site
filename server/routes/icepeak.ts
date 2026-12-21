import { Router } from 'express'
import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const REPO_URL = 'https://github.com/D7TUN6/Sn0wflakeOS-icepeak.git'
const QEMU_BASE = 'https://ktock.github.io/qemu-wasm-demo/images/alpine-x86_64/'
const QEMU_FILES = ['out.js', 'qemu-system-x86_64.wasm', 'qemu-system-x86_64.worker.js', 'load-rom.js', 'load-rom.data']
const BUILD_TIMEOUT_MS = 20 * 60_000

type Phase = 'idle' | 'running' | 'ready' | 'error'
type JobState = { phase: Phase; message: string; updatedAt: number; head?: string }

type RunResult = { code: number; stdout: string; stderr: string }

function run(command: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number } = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: opts.cwd, env: opts.env ?? process.env })
    let stdout = ''
    let stderr = ''
    const keep = (value: string, chunk: Buffer) => (value + chunk.toString()).slice(-16_000)
    child.stdout?.on('data', (chunk: Buffer) => (stdout = keep(stdout, chunk)))
    child.stderr?.on('data', (chunk: Buffer) => (stderr = keep(stderr, chunk)))
    const timer = setTimeout(() => {
      stderr += '\n[icepeak] command timed out'
      child.kill('SIGKILL')
    }, opts.timeoutMs ?? BUILD_TIMEOUT_MS)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: 127, stdout, stderr: stderr + String(error) })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code: code ?? 1, stdout, stderr })
    })
  })
}

async function download(url: string, dest: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) })
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  if (data.length === 0) throw new Error(`${url}: empty response`)
  await writeFile(dest + '.tmp', data)
  await rename(dest + '.tmp', dest)
}

export function createIcepeakRouter(opts: { root: string }) {
  const dataDir = process.env.ICEPEAK_DIR ?? (existsSync('/data') ? '/data/icepeak' : path.join(opts.root, '.icepeak'))
  const srcDir = path.join(dataDir, 'src')
  const bootDir = path.join(dataDir, 'boot')
  const qemuDir = path.join(dataDir, 'qemu')
  const bootLoaderTemplate = path.join(opts.root, 'public', 'icepeak', 'runner.html')

  let state: JobState = { phase: 'idle', message: '', updatedAt: Date.now() }
  let job: Promise<void> | null = null

  const setState = (phase: Phase, message: string, head?: string) => {
    state = { phase, message, updatedAt: Date.now(), head }
  }

  async function git(args: string[]) {
    return run('git', args, { cwd: srcDir, timeoutMs: 300_000 })
  }

  const prebuiltIso = path.join(dataDir, 'prebuilt.iso')

  async function prepare() {
    await mkdir(bootDir, { recursive: true })
    await mkdir(qemuDir, { recursive: true })
    // The production image has neither git nor Nix: serve a prebuilt ISO when
    // one has been staged instead of trying to build the OS online.
    if (existsSync(prebuiltIso)) {
      setState('ready', 'using prebuilt boot image')
      return
    }
    setState('running', 'fetching repository')

    if (!existsSync(path.join(srcDir, '.git'))) {
      await mkdir(srcDir, { recursive: true })
      const clone = await run('git', ['clone', '--depth', '1', REPO_URL, '.'], { cwd: srcDir, timeoutMs: 300_000 })
      if (clone.code !== 0) throw new Error(`git clone failed: ${clone.stderr.slice(-400)}`)
    } else {
      const fetch = await git(['fetch', '--depth', '1', 'origin'])
      if (fetch.code !== 0) throw new Error(`git fetch failed: ${fetch.stderr.slice(-400)}`)
      const reset = await git(['reset', '--hard', 'origin/HEAD'])
      if (reset.code !== 0) throw new Error(`git reset failed: ${reset.stderr.slice(-400)}`)
    }
    const headResult = await git(['rev-parse', 'HEAD'])
    const head = headResult.stdout.trim()

    setState('running', 'fetching qemu assets', head)
    for (const name of QEMU_FILES) {
      const dest = path.join(qemuDir, name)
      if (existsSync(dest) && (await stat(dest)).size > 0) continue
      await download(QEMU_BASE + name, dest)
    }

    const efi = path.join(bootDir, 'efi.img')
    const ovmf = path.join(bootDir, 'OVMF.fd')
    const stampPath = path.join(bootDir, 'head.txt')
    let stamp = ''
    try {
      stamp = (await readFile(stampPath, 'utf8')).trim()
    } catch {}
    if (existsSync(efi) && existsSync(ovmf) && stamp === head) {
      setState('ready', 'boot image is up to date', head)
      return
    }

    setState('running', 'building boot image (low priority)', head)
    const ionice = await run('sh', ['-c', 'command -v ionice'])
    const prefix = ionice.code === 0 ? ['ionice', '-c', '3', 'nice', '-n', '19'] : ['nice', '-n', '19']
    const keep = [
      'PATH', 'HOME', 'USER', 'LOGNAME', 'TERM', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR',
      'XDG_RUNTIME_DIR', 'XDG_CACHE_HOME', 'NIX_SSL_CERT_FILE', 'SSL_CERT_FILE', 'SSH_AUTH_SOCK',
    ]
    const env: NodeJS.ProcessEnv = {}
    for (const key of keep) if (process.env[key]) env[key] = process.env[key]
    Object.assign(env, { ICEPEAK_SRC: srcDir, ICEPEAK_BOOT: bootDir, ICEPEAK_HEAD: head, TMPDIR: '/tmp' })

    const script = [
      'set -eu',
      'cd "$ICEPEAK_SRC"',
      'eval "$(nix print-dev-env)"',
      'eval "${shellHook:-}"',
      './build.sh',
      'cp build/iso/efi.img "$ICEPEAK_BOOT/efi.img"',
      'cp "$OVMF_FD" "$ICEPEAK_BOOT/OVMF.fd"',
      'cp sn0wflake.iso "$ICEPEAK_BOOT/sn0wflake.iso"',
      'cat "$ICEPEAK_BOOT/OVMF.fd" "$ICEPEAK_BOOT/efi.img" "$ICEPEAK_BOOT/sn0wflake.iso" > "$ICEPEAK_BOOT/boot.data"',
      'printf %s "$ICEPEAK_HEAD" > "$ICEPEAK_BOOT/head.txt"',
    ].join('\n')
    const build = await run(
      prefix[0],
      [...prefix.slice(1), 'timeout', '1200', 'bash', '-c', script],
      { cwd: srcDir, env },
    )
    await writeFile(
      path.join(dataDir, 'build.log'),
      `src=${srcDir}\nhead=${head}\n--- stdout ---\n${build.stdout}\n--- stderr ---\n${build.stderr}\n`,
    )
    if (build.code !== 0) throw new Error(`build failed: ${(build.stderr || build.stdout).slice(-600)}`)
    setState('ready', 'boot image ready', head)
  }

  function start() {
    if (job) return
    job = prepare()
      .catch((error) => {
        setState('error', error instanceof Error ? error.message : String(error))
      })
      .finally(() => {
        job = null
      })
  }

  const router = Router()

  router.get('/status', (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(state)
  })

  router.get('/prepare', (_req, res) => {
    if (state.phase === 'idle' || state.phase === 'error') start()
    res.status(202).json(state)
  })

  router.get('/runner', async (_req, res) => {
    res.set('Cross-Origin-Opener-Policy', 'same-origin')
    res.set('Cross-Origin-Embedder-Policy', 'require-corp')
    res.set(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "connect-src 'self'",
        "worker-src 'self' blob:",
        "frame-ancestors 'self'",
      ].join('; '),
    )
    res.type('html')
    res.send(await readFile(bootLoaderTemplate))
  })

  router.get('/assets/:name', (req, res) => {
    const name = String(req.params.name)
    if (!QEMU_FILES.includes(name)) return res.status(404).end()
    const file = path.join(qemuDir, name)
    if (!existsSync(file)) return res.status(404).end()
    res.set('Cache-Control', 'public, max-age=3600')
    if (name.endsWith('.wasm')) res.type('application/wasm')
    else if (name.endsWith('.js')) res.type('text/javascript')
    else res.type('application/octet-stream')
    createReadStream(file).pipe(res)
  })

  // The published v86 browser bundle resolves its wasm relative to the page.
  router.get('/build/:name', (req, res) => {
    const name = String(req.params.name)
    if (!/^v86(-mem64|-fallback)?\.wasm$/.test(name)) return res.status(404).end()
    const file = path.join(opts.root, 'public', 'icepeak', 'v86', 'v86.wasm')
    if (!existsSync(file)) return res.status(404).end()
    res.set('Cache-Control', 'public, max-age=3600')
    res.type('application/wasm')
    createReadStream(file).pipe(res)
  })

  router.get('/boot/:name', async (req, res) => {
    const name = String(req.params.name)
    if (name === 'boot.loader.js') {
      const template = await readFile(path.join(qemuDir, 'load-rom.js'), 'utf8')
      const sizeOf = async (name: string) =>
        existsSync(path.join(bootDir, name)) ? (await stat(path.join(bootDir, name))).size : 0
      const ovmfSize = await sizeOf('OVMF.fd')
      const efiSize = await sizeOf('efi.img')
      const isoSize = await sizeOf('sn0wflake.iso')
      if (ovmfSize === 0 || efiSize === 0) return res.status(404).end()
      const files = [
        { filename: '/pack-boot/OVMF.fd', start: 0, end: ovmfSize },
        { filename: '/pack-boot/efi.img', start: ovmfSize, end: ovmfSize + efiSize },
      ]
      if (isoSize > 0) {
        files.push({ filename: '/pack-boot/sn0wflake.iso', start: ovmfSize + efiSize, end: ovmfSize + efiSize + isoSize })
      }
      const metadata = { files, remote_package_size: ovmfSize + efiSize + isoSize }
      const loader = template
        .replace(/var PACKAGE_NAME = '[^']*';/, "var PACKAGE_NAME = 'boot.data';")
        .replace(/var REMOTE_PACKAGE_BASE = '[^']*';/, "var REMOTE_PACKAGE_BASE = 'boot.data';")
        .replace(/loadPackage\(\{[\s\S]*?\}\);/, `loadPackage(${JSON.stringify(metadata)});`)
      res.set('Cache-Control', 'no-store')
      res.type('text/javascript').send(loader)
      return
    }
    if (!['boot.data', 'efi.img', 'OVMF.fd', 'sn0wflake.iso'].includes(name)) return res.status(404).end()
    let file = path.join(bootDir, name)
    if (name === 'sn0wflake.iso' && !existsSync(file) && existsSync(prebuiltIso)) file = prebuiltIso
    if (!existsSync(file)) return res.status(404).end()
    res.set('Cache-Control', 'no-store')
    res.type('application/octet-stream')
    createReadStream(file).pipe(res)
  })

  return router
}
