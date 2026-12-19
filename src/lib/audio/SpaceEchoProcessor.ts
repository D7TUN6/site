import type { AudioEngineState } from './types.js'
import { WorkletPlugin } from './worklet-plugin.js'
import { registerPlugin } from './plugin-registry.js'
import type { AudioPlugin } from './plugin-registry.js'

export class SpaceEchoProcessor extends WorkletPlugin {
  constructor(ctx: AudioContext) {
    super(ctx, 'space-echo-processor')
  }

  protected isEnabled(state: AudioEngineState): boolean {
    return state.spaceEchoEnabled
  }

  protected buildMessage(state: AudioEngineState): Record<string, unknown> {
    return {
      enabled: state.spaceEchoEnabled,
      mode: state.spaceEchoMode,
      rate: state.spaceEchoRate,
      intensity: state.spaceEchoIntensity,
      bass: state.spaceEchoBass,
      treble: state.spaceEchoTreble,
      echoVolume: state.spaceEchoEchoVolume,
      reverbVolume: state.spaceEchoReverbVolume,
      stereo: state.spaceEchoStereo,
    }
  }
}

registerPlugin(
  'space-echo',
  SpaceEchoProcessor as unknown as new (ctx: AudioContext) => AudioPlugin,
)
