import type Hls from 'hls.js/light'

type HlsModule = { default: typeof Hls }

let hlsModule: HlsModule | null = null

export async function getHls(): Promise<HlsModule['default']> {
  if (!hlsModule) hlsModule = await import('hls.js/light')
  return hlsModule.default
}
