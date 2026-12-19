import type { AudioEngineState } from './types.js'
import { WorkletPlugin } from './worklet-plugin.js'
import { registerPlugin } from './plugin-registry.js'
import type { AudioPlugin } from './plugin-registry.js'

export class BiscuitProcessor extends WorkletPlugin {
  constructor(ctx: AudioContext) {
    super(ctx, 'biscuit-processor')
  }

  protected isEnabled(state: AudioEngineState): boolean {
    return state.biscuitEnabled
  }

  protected buildMessage(state: AudioEngineState): Record<string, unknown> {
    return {
      enabled: state.biscuitEnabled,
      drive: state.biscuitDrive,
      clock: state.biscuitClock,
      naked: state.biscuitNaked,
      dressed: state.biscuitDressed,
      freq: state.biscuitFreq,
      q: state.biscuitQ,
      filter: state.biscuitFilter,
      bits: state.biscuitBits,
      invert: state.biscuitInvert,
      brain: state.biscuitBrain,
      brainOn: state.biscuitBrainOn,
      brainAmount: state.biscuitBrainAmount,
      brainRate: state.biscuitBrainRate,
    }
  }
}

registerPlugin(
  'biscuit',
  BiscuitProcessor as unknown as new (ctx: AudioContext) => AudioPlugin,
)
