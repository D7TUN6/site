export type HldsPlayer = {
  name: string
  score: number
  duration: number
}

export type HldsOnlineStatus = {
  ok: true
  online: true
  kind: 'hlds'
  slug: string
  host: string
  port: number
  pingMs: number
  checkedAt: number
  cached?: boolean
  name: string
  map: string
  folder: string
  game: string
  players: number
  maxPlayers: number
  bots: number
  version: string
  playerList: HldsPlayer[]
}

export type MinecraftOnlineStatus = {
  ok: true
  online: true
  kind: 'minecraft'
  slug: string
  host: string
  port: number
  pingMs: number
  checkedAt: number
  cached?: boolean
  version: { name: string; protocol: number }
  players: number
  maxPlayers: number
  playerNames: string[]
  motd: string
  favicon: string | null
}

export type ServerOfflineStatus = {
  ok: false
  online: false
  kind: 'hlds' | 'minecraft'
  slug: string
  host: string
  port: number
  pingMs: null
  checkedAt: number
  cached?: boolean
  error: string
}

export type ServerStatus = HldsOnlineStatus | MinecraftOnlineStatus | ServerOfflineStatus
