import dgram from 'node:dgram'
import net from 'node:net'
import type { ServerProject } from '../../shared/project-model.js'
import type { HldsPlayer, ServerStatus } from '../../shared/server-status.js'

const A2S_HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff])
const A2S_INFO_REQUEST = Buffer.concat([A2S_HEADER, Buffer.from('TSource Engine Query\0')])

type UdpReply = { buf: Buffer; pingMs: number }

function queryUdp(host: string, port: number, payload: Buffer, timeoutMs: number): Promise<UdpReply> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4')
    const started = Date.now()
    let settled = false
    const finish = (err: Error | null, reply?: UdpReply) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {}
      if (err) reject(err)
      else resolve(reply!)
    }
    const timer = setTimeout(() => finish(new Error('query timeout')), timeoutMs)
    timer.unref?.()
    socket.on('error', (err) => finish(err))
    socket.on('message', (msg) => {
      finish(null, { buf: msg, pingMs: Math.max(1, Date.now() - started) })
    })
    socket.send(payload, port, host, (err) => {
      if (err) finish(err)
    })
  })
}

function readCString(buf: Buffer, offset: number): { value: string; next: number } {
  const end = buf.indexOf(0, offset)
  if (end === -1) return { value: buf.subarray(offset).toString('utf8'), next: buf.length }
  return { value: buf.subarray(offset, end).toString('utf8'), next: end + 1 }
}

function parseHldsPlayers(buf: Buffer): HldsPlayer[] {
  if (buf.length < 6 || buf[4] !== 0x44) return []
  const count = buf[5]
  const out: HldsPlayer[] = []
  let off = 6
  for (let i = 0; i < count; i++) {
    if (off >= buf.length) break
    off++ // player index
    const nameInfo = readCString(buf, off)
    off = nameInfo.next
    if (off + 8 > buf.length) break
    const score = buf.readInt32LE(off)
    off += 4
    const duration = buf.readFloatLE(off)
    off += 4
    out.push({ name: nameInfo.value, score, duration })
  }
  return out.slice(0, 64)
}

function queryHldsPlayers(host: string, port: number): Promise<HldsPlayer[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4')
    let settled = false
    const finish = (players: HldsPlayer[]) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try {
        socket.close()
      } catch {}
      resolve(players)
    }
    const timer = setTimeout(() => finish([]), 1500)
    timer.unref?.()
    socket.on('error', () => finish([]))
    socket.on('message', (msg) => {
      if (msg.length < 5) return
      const type = msg[4]
      if (type === 0x41 && msg.length >= 9) {
        const challenge = msg.subarray(5, 9)
        const request = Buffer.concat([A2S_HEADER, Buffer.from('U'), challenge])
        socket.send(request, port, host, (err) => {
          if (err) finish([])
        })
        return
      }
      if (type === 0x44) finish(parseHldsPlayers(msg))
    })
    const request = Buffer.concat([A2S_HEADER, Buffer.from('U'), Buffer.from([0xff, 0xff, 0xff, 0xff])])
    socket.send(request, port, host, (err) => {
      if (err) finish([])
    })
  })
}

async function queryHlds(host: string, port: number) {
  const { buf, pingMs } = await queryUdp(host, port, A2S_INFO_REQUEST, 2500)
  if (buf.length < 6 || buf.readUInt32LE(0) !== 0xffffffff) throw new Error('invalid A2S response')
  const type = buf[4]
  if (type !== 0x49) throw new Error(`unexpected A2S response type 0x${type.toString(16)}`)
  let off = 5
  off++ // protocol
  const nameInfo = readCString(buf, off)
  off = nameInfo.next
  const mapInfo = readCString(buf, off)
  off = mapInfo.next
  const folderInfo = readCString(buf, off)
  off = folderInfo.next
  const gameInfo = readCString(buf, off)
  off = gameInfo.next
  if (off + 9 > buf.length) throw new Error('truncated A2S response')
  const appId = buf.readUInt16LE(off)
  off += 2
  const players = buf[off++]
  const maxPlayers = buf[off++]
  const bots = buf[off++]
  off++ // server type
  off++ // environment
  off++ // visibility
  off++ // VAC
  const versionInfo = readCString(buf, off)
  let playerList: HldsPlayer[] = []
  if (players > 0) {
    try {
      playerList = await queryHldsPlayers(host, port)
    } catch {}
  }
  return {
    pingMs,
    name: nameInfo.value,
    map: mapInfo.value,
    folder: folderInfo.value,
    game: gameInfo.value || `app ${appId}`,
    players,
    maxPlayers,
    bots,
    version: versionInfo.value,
    playerList,
  }
}

function encodeVarInt(value: number): Buffer {
  let n = value >>> 0
  const bytes: number[] = []
  do {
    let byte = n & 0x7f
    n >>>= 7
    if (n !== 0) byte |= 0x80
    bytes.push(byte)
  } while (n !== 0)
  return Buffer.from(bytes)
}

function readVarInt(buf: Buffer, offset: number): { value: number; size: number } | null {
  let value = 0
  let size = 0
  let shift = 0
  while (offset + size < buf.length && size < 5) {
    const byte = buf[offset + size]
    value |= (byte & 0x7f) << shift
    size++
    if ((byte & 0x80) === 0) return { value: value >>> 0, size }
    shift += 7
  }
  return null
}

function flattenChat(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(flattenChat).join('')
  if (!value || typeof value !== 'object') return ''
  const obj = value as Record<string, unknown>
  let out = typeof obj.text === 'string' ? obj.text : ''
  if (!out && typeof obj.translate === 'string') out = obj.translate
  if (Array.isArray(obj.with)) out += obj.with.map(flattenChat).join('')
  if (Array.isArray(obj.extra)) out += obj.extra.map(flattenChat).join('')
  return out
}

function queryMinecraft(host: string, port: number, timeoutMs = 3000): Promise<{
  pingMs: number
  version: { name: string; protocol: number }
  players: number
  maxPlayers: number
  playerNames: string[]
  motd: string
  favicon: string | null
}> {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const socket = net.createConnection({ host, port })
    let buf = Buffer.alloc(0)
    let settled = false
    const finish = (err: Error | null, result?: Parameters<typeof resolve>[0]) => {
      if (settled) return
      settled = true
      socket.setTimeout(0)
      socket.destroy()
      if (err) reject(err)
      else resolve(result!)
    }
    socket.setTimeout(timeoutMs, () => finish(new Error('query timeout')))
    socket.on('error', (err) => finish(err))
    socket.on('close', () => {
      if (!settled) finish(new Error('connection closed'))
    })
    socket.on('connect', () => {
      const hostBuf = Buffer.from(host, 'utf8')
      const portBuf = Buffer.from([(port >> 8) & 0xff, port & 0xff])
      const handshake = Buffer.concat([
        encodeVarInt(0),
        encodeVarInt(772),
        encodeVarInt(hostBuf.length),
        hostBuf,
        portBuf,
        encodeVarInt(1),
      ])
      const packet = Buffer.concat([encodeVarInt(handshake.length), handshake, Buffer.from([0x01, 0x00])])
      socket.write(packet)
    })
    socket.on('data', (chunk) => {
      const chunkBuf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      buf = Buffer.concat([buf, Buffer.from(chunkBuf)])
      const lenInfo = readVarInt(buf, 0)
      if (!lenInfo) return
      const packetEnd = lenInfo.size + lenInfo.value
      if (buf.length < packetEnd) return
      const idInfo = readVarInt(buf, lenInfo.size)
      if (!idInfo || idInfo.value !== 0) {
        finish(new Error('unexpected status packet'))
        return
      }
      const strOffset = lenInfo.size + idInfo.size
      const strInfo = readVarInt(buf, strOffset)
      if (!strInfo) {
        finish(new Error('invalid status packet'))
        return
      }
      const jsonStart = strOffset + strInfo.size
      const jsonEnd = jsonStart + strInfo.value
      if (buf.length < jsonEnd) return
      try {
        const json = JSON.parse(buf.subarray(jsonStart, jsonEnd).toString('utf8')) as Record<string, unknown>
        const versionRaw = json.version && typeof json.version === 'object' ? (json.version as Record<string, unknown>) : {}
        const playersRaw = json.players && typeof json.players === 'object' ? (json.players as Record<string, unknown>) : {}
        const sample = Array.isArray(playersRaw.sample) ? playersRaw.sample : []
        const playerNames = sample
          .map((entry) => (entry && typeof entry === 'object' ? (entry as Record<string, unknown>).name : ''))
          .filter((name): name is string => typeof name === 'string' && name.length > 0)
          .slice(0, 100)
        const favicon = typeof json.favicon === 'string' ? json.favicon.slice(0, 300_000) : null
        finish(null, {
          pingMs: Math.max(1, Date.now() - started),
          version: {
            name: typeof versionRaw.name === 'string' ? versionRaw.name : 'unknown',
            protocol: typeof versionRaw.protocol === 'number' ? versionRaw.protocol : 0,
          },
          players: typeof playersRaw.online === 'number' ? playersRaw.online : 0,
          maxPlayers: typeof playersRaw.max === 'number' ? playersRaw.max : 0,
          playerNames,
          motd: flattenChat(json.description).trim(),
          favicon,
        })
      } catch (err) {
        finish(err instanceof Error ? err : new Error('invalid status json'))
      }
    })
  })
}

export function createGameStatusService(opts: { ttlMs?: number } = {}) {
  const ttlMs = opts.ttlMs ?? 5000
  const cache = new Map<string, { expiresAt: number; value: ServerStatus }>()
  const inflight = new Map<string, Promise<ServerStatus>>()

  async function fetchStatus(project: ServerProject): Promise<ServerStatus> {
    const base = { slug: project.slug, host: project.host, port: project.port }
    if (!project.host) {
      return {
        ok: false,
        online: false,
        kind: project.kind,
        ...base,
        pingMs: null,
        checkedAt: Date.now(),
        error: 'No server host configured',
      }
    }
    try {
      if (project.kind === 'minecraft') {
        const status = await queryMinecraft(project.host, project.port)
        return {
          ok: true,
          online: true,
          kind: 'minecraft',
          ...base,
          ...status,
          checkedAt: Date.now(),
        }
      }
      const status = await queryHlds(project.host, project.port)
      return {
        ok: true,
        online: true,
        kind: 'hlds',
        ...base,
        ...status,
        checkedAt: Date.now(),
      }
    } catch (err) {
      return {
        ok: false,
        online: false,
        kind: project.kind,
        ...base,
        pingMs: null,
        checkedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Server unreachable',
      }
    }
  }

  function getStatus(project: ServerProject): Promise<ServerStatus> {
    const key = `${project.kind}:${project.host}:${project.port}`
    const now = Date.now()
    const hit = cache.get(key)
    if (hit && hit.expiresAt > now) return Promise.resolve({ ...hit.value, cached: true })
    const pending = inflight.get(key)
    if (pending) return pending
    const request = fetchStatus(project)
      .then((value) => {
        cache.set(key, { expiresAt: Date.now() + ttlMs, value })
        return value
      })
      .finally(() => {
        inflight.delete(key)
      })
    inflight.set(key, request)
    return request
  }

  return { getStatus }
}

export type GameStatusService = ReturnType<typeof createGameStatusService>
