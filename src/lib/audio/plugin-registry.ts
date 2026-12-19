import type { AudioEngineState } from './types.js'

export interface AudioPlugin {
  inputNode: AudioNode
  outputNode: AudioNode
  connect: (input: AudioNode) => AudioNode
  sync: (state: AudioEngineState) => void
  resetRefs: () => void
  collectNodes: (anchor: Set<object>) => void
}

type PluginCtor = new (ctx: AudioContext) => AudioPlugin

const registry = new Map<string, PluginCtor>()

export function registerPlugin(name: string, ctor: PluginCtor) {
  registry.set(name, ctor)
}

export function createPlugins(ctx: AudioContext): AudioPlugin[] {
  return Array.from(registry.values()).map((ctor) => new ctor(ctx))
}
