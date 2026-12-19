import type { AudioEngineState } from './types.js'
import { WorkletPlugin } from './worklet-plugin.js'
import { registerPlugin } from './plugin-registry.js'
import type { AudioPlugin } from './plugin-registry.js'

export class DimensionCProcessor extends WorkletPlugin {
  constructor(ctx: AudioContext) {
    super(ctx, 'dimension-c-processor')
  }

  protected isEnabled(state: AudioEngineState): boolean {
    return state.dimensionCEnabled
  }

  protected buildMessage(state: AudioEngineState): Record<string, unknown> {
    return {
      enabled: state.dimensionCEnabled,
      variant: state.dimensionCVariant,
      mode: state.dimensionCMode,
      level: state.dimensionCLevel,
      depth: state.dimensionCDepth,
    }
  }
}

registerPlugin(
  'dimension-c',
  DimensionCProcessor as unknown as new (ctx: AudioContext) => AudioPlugin,
)
