type HlsModule = typeof import('hls.js/light')

let hlsModule: HlsModule | null = null

export async function getHls(): Promise<HlsModule['default']> {
  if (!hlsModule) hlsModule = await import('hls.js/light')
  return hlsModule.default
}
