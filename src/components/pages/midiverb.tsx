import { For, Show, createEffect, createSignal, onCleanup } from 'solid-js'
import { MidiverbGear } from '@/components/midiverb-gear'
import { MidiverbProcessor } from '@/lib/audio/MidiverbProcessor'
import type { AudioEngineState } from '@/lib/audio/types'
import { getMidiverbProgram } from '@/lib/audio/midiverb-programs'
import { midiverbIrAvailable } from '@/lib/audio/midiverb-irs'
import type { Lang } from '@/types/content'

type DeviceKind = 'file' | 'mic'

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function MidiverbPage(props: { lang: Lang }) {
  void props.lang
  const [enabled, setEnabled] = createSignal(true)
  const [program, setProgram] = createSignal(16)
  const [engineMode, setEngineMode] = createSignal<'algo' | 'convol'>('algo')
  const [input, setInput] = createSignal(0.7)
  const [mix, setMix] = createSignal(0.32)
  const [output, setOutput] = createSignal(0.75)
  const [ovld, setOvld] = createSignal(false)

  const [mvEntry, setMvEntry] = createSignal('')
  const [mvMode, setMvMode] = createSignal<'prgm' | 'patch' | 'chan'>('prgm')
  const [mvPatchSlot, setMvPatchSlot] = createSignal(-1)
  const [mvPatchMap, setMvPatchMap] = createSignal<number[]>(Array.from({ length: 32 }, (_, i) => i + 1))
  const [mvChannel, setMvChannel] = createSignal(1)

  const [sourceKind, setSourceKind] = createSignal<DeviceKind>('file')
  const [fileName, setFileName] = createSignal('')
  const [playing, setPlaying] = createSignal(false)
  const [curTime, setCurTime] = createSignal(0)
  const [duration, setDuration] = createSignal(0)
  const [loop, setLoop] = createSignal(false)
  const [micActive, setMicActive] = createSignal(false)
  const [monitor, setMonitor] = createSignal(false)
  const [audioInputs, setAudioInputs] = createSignal<MediaDeviceInfo[]>([])
  const [audioOutputs, setAudioOutputs] = createSignal<MediaDeviceInfo[]>([])
  const [selectedInput, setSelectedInput] = createSignal('')
  const [selectedOutput, setSelectedOutput] = createSignal('')
  const [error, setError] = createSignal('')
  const [dragOver, setDragOver] = createSignal(false)
  const canSetSink = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype

  let ctx: AudioContext | null = null
  let proc: MidiverbProcessor | null = null
  let inputGain: GainNode | null = null
  let monitorGain: GainNode | null = null
  let fileSource: MediaElementAudioSourceNode | null = null
  let micSource: MediaStreamAudioSourceNode | null = null
  let micStream: MediaStream | null = null
  let analyser: AnalyserNode | null = null
  let ovldTimer: ReturnType<typeof setInterval> | undefined
  let ovldUntil = 0
  let fileEl: HTMLAudioElement | undefined
  let fileUrl = ''

  function fakeState(): AudioEngineState {
    return {
      midiverbEnabled: enabled(),
      midiverbMode: engineMode(),
      midiverbProgram: program(),
      midiverbInput: input(),
      midiverbMix: mix(),
      midiverbOutput: output(),
    } as unknown as AudioEngineState
  }

  function applyState() {
    if (!ctx || !proc) return
    proc.sync(fakeState())
  }

  createEffect(() => {
    // track all midiverb signals
    enabled()
    program()
    engineMode()
    input()
    mix()
    output()
    applyState()
  })

  function ensureCtx(): AudioContext | null {
    if (ctx) return ctx
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) {
      setError('Web Audio is not available in this browser.')
      return null
    }
    ctx = new AC()
    proc = new MidiverbProcessor(ctx)
    inputGain = ctx.createGain()
    const master = ctx.createGain()
    monitorGain = ctx.createGain()
    monitorGain.gain.value = 0
    inputGain.connect(proc.inputNode)
    inputGain.connect(monitorGain)
    monitorGain.connect(master)
    proc.outputNode.connect(master)
    master.connect(ctx.destination)
    analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    proc.dspNode.connect(analyser)
    const buf = new Float32Array(analyser.fftSize)
    ovldTimer = setInterval(() => {
      if (!analyser || !ctx) return
      analyser.getFloatTimeDomainData(buf)
      let peak = 0
      for (let i = 0; i < buf.length; i++) {
        const a = buf[i] < 0 ? -buf[i] : buf[i]
        if (a > peak) peak = a
      }
      if (peak >= 0.92) ovldUntil = performance.now() + 140
      const on = ovldUntil > performance.now()
      if (on !== ovld()) setOvld(on)
    }, 60)
    applyState()
    return ctx
  }

  function ensureFileSource(): MediaElementAudioSourceNode | null {
    const ac = ensureCtx()
    if (!ac || !fileEl || !inputGain) return null
    if (!fileSource) {
      fileSource = ac.createMediaElementSource(fileEl)
      fileSource.connect(inputGain)
    }
    return fileSource
  }

  async function refreshDevices() {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      setAudioInputs(devices.filter((d) => d.kind === 'audioinput'))
      setAudioOutputs(devices.filter((d) => d.kind === 'audiooutput'))
    } catch {
      // device labels need a permission grant first; lists stay empty
    }
  }

  function setFile(file: File) {
    setError('')
    if (!file.type.startsWith('audio') && !/\.(wav|mp3|ogg|opus|flac|m4a)$/i.test(file.name)) {
      setError('That file does not look like audio. Use wav, mp3, ogg, opus or flac.')
      return
    }
    stopMic()
    setSourceKind('file')
    if (fileUrl) URL.revokeObjectURL(fileUrl)
    fileUrl = URL.createObjectURL(file)
    setFileName(file.name)
    if (fileEl) {
      fileEl.src = fileUrl
      fileEl.load()
    }
    setCurTime(0)
  }

  function stopMic() {
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop())
      micStream = null
    }
    if (micSource) {
      try {
        micSource.disconnect()
      } catch {
        // already detached
      }
      micSource = null
    }
    setMicActive(false)
  }

  async function startMic() {
    const ac = ensureCtx()
    if (!ac || !inputGain) return
    setError('')
    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedInput() ? { deviceId: { exact: selectedInput() } } : true,
      }
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      stopMic()
      micStream = stream
      micSource = ac.createMediaStreamSource(stream)
      micSource.connect(inputGain)
      setMicActive(true)
      setSourceKind('mic')
      if (fileEl) fileEl.pause()
      setPlaying(false)
      await ac.resume()
      await refreshDevices()
    } catch {
      setError('Microphone access was denied or no input device is available.')
    }
  }

  async function togglePlay() {
    const ac = ensureCtx()
    if (!ac) return
    await ac.resume()
    if (sourceKind() === 'mic') return
    if (!fileEl || !fileEl.src) {
      setError('Load an audio file first.')
      return
    }
    ensureFileSource()
    if (fileEl.paused) {
      try {
        await fileEl.play()
      } catch {
        setError('Playback was blocked. Press play again.')
      }
    } else {
      fileEl.pause()
    }
  }

  function seek(to: number) {
    if (!fileEl || !Number.isFinite(to)) return
    fileEl.currentTime = Math.max(0, Math.min(to, fileEl.duration || to))
    setCurTime(fileEl.currentTime)
  }

  async function applyOutputDevice(id: string) {
    setSelectedOutput(id)
    if (!ctx) return
    const ac = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
    if (typeof ac.setSinkId === 'function') {
      try {
        await ac.setSinkId(id)
      } catch {
        setError('Could not switch the output device.')
      }
    }
  }

  function setModeAll(mode: 'prgm' | 'patch' | 'chan') {
    setMvEntry('')
    setMvPatchSlot(-1)
    setMvMode(mode)
  }

  function handleDigit(digit: number) {
    const entry = mvEntry()
    if (entry.length === 0) {
      setMvEntry(String(digit))
      return
    }
    const value = Number(entry + String(digit))
    setMvEntry('')
    const mode = mvMode()
    if (mode === 'patch') {
      if (mvPatchSlot() < 0) {
        if (value >= 0 && value <= 31) setMvPatchSlot(value)
        else setMvMode('prgm')
      } else {
        const prog = Math.max(1, Math.min(99, value || 1))
        const map = mvPatchMap().slice()
        map[mvPatchSlot()] = prog
        setMvPatchMap(map)
        setProgram(prog)
        setMvPatchSlot(-1)
        setMvMode('prgm')
      }
      return
    }
    if (mode === 'chan') {
      if (value >= 1 && value <= 16) setMvChannel(value)
      setMvMode('prgm')
      return
    }
    setProgram(Math.max(1, Math.min(99, value || 1)))
  }

  function stepProgram(delta: number) {
    setMvEntry('')
    setMvMode('prgm')
    setMvPatchSlot(-1)
    setProgram(((program() - 1 + delta + 99) % 99) + 1)
  }

  function digits(): [string, string] {
    const entry = mvEntry()
    if (entry.length > 0) return [entry[0] ?? ' ', entry[1] ?? ' ']
    if (mvMode() === 'patch') {
      const slot = mvPatchSlot() >= 0 ? mvPatchSlot() : 0
      const s2 = String(slot).padStart(2, '0')
      return [s2[0], s2[1]]
    }
    if (mvMode() === 'chan') {
      const s2 = String(mvChannel()).padStart(2, '0')
      return [s2[0], s2[1]]
    }
    const s2 = String(program()).padStart(2, '0')
    return [s2[0], s2[1]]
  }

  onCleanup(() => {
    if (ovldTimer) clearInterval(ovldTimer)
    stopMic()
    if (fileUrl) URL.revokeObjectURL(fileUrl)
    if (ctx) void ctx.close().catch(() => {})
  })

  const progInfo = () => getMidiverbProgram(program())

  return (
    <article class="mv2-page">
      <h1>alesis midiverb ii web</h1>
      <p class="mv2-intro">
        Full hardware emulation of the Alesis Midiverb II in your browser. Load a file or route any
        computer audio through your microphone or a virtual cable into this rack, turn the knobs,
        and hear the real thing. Dry and wet come from the MIX knob on the unit, just like on
        hardware. No sliders for the effect: everything is on the rack.
      </p>

      <div
        class={`mv2-dropzone${dragOver() ? ' is-over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          const file = e.dataTransfer?.files?.[0]
          if (file) setFile(file)
        }}
      >
        <MidiverbGear
          input={input()}
          mix={mix()}
          output={output()}
          ovld={ovld()}
          signalOn={enabled()}
          enabled={enabled()}
          digits={digits().join('')}
          mode={mvMode()}
          onInput={(v) => {
            ensureCtx()
            setInput(v)
          }}
          onMix={(v) => {
            ensureCtx()
            setMix(v)
          }}
          onOutput={(v) => {
            ensureCtx()
            setOutput(v)
          }}
          onDigit={(d) => {
            ensureCtx()
            handleDigit(d)
          }}
          onPatch={() => setModeAll(mvMode() === 'patch' ? 'prgm' : 'patch')}
          onProg={() => setModeAll('prgm')}
          onChan={() => setModeAll(mvMode() === 'chan' ? 'prgm' : 'chan')}
          onStore={() => {
            if (mvMode() === 'patch' && mvPatchSlot() >= 0) {
              const map = mvPatchMap().slice()
              map[mvPatchSlot()] = program()
              setMvPatchMap(map)
            }
            setModeAll('prgm')
          }}
        />
        <div class="hw-mv-under">
          <div class="hw-mv-caption">
            <span class="hw-web-title">PROGRAM</span>
            <b class="hw-mv-caption-num">{String(program()).padStart(2, '0')}</b>
            <span class="hw-mv-caption-name">{progInfo().name}</span>
            <em>{progInfo().bank}</em>
            <Show when={engineMode() === 'convol' && !midiverbIrAvailable(program())}>
              <em class="hw-mv-fallback">ALGO FALLBACK</em>
            </Show>
          </div>
          <div class="hw-mv-mode" role="group" aria-label="power and engine">
            <button
              type="button"
              class={`hw-web-btn hw-web-toggle${enabled() ? ' is-on' : ''}`}
              onClick={() => {
                ensureCtx()
                setEnabled((v) => !v)
              }}
              aria-pressed={enabled()}
              title="Power"
            >
              POWER
            </button>
            <button
              type="button"
              class="hw-web-btn hw-web-toggle"
              onClick={() => {
                ensureCtx()
                stepProgram(-1)
              }}
              title="Previous program"
            >
              DOWN
            </button>
            <button
              type="button"
              class="hw-web-btn hw-web-toggle"
              onClick={() => {
                ensureCtx()
                stepProgram(1)
              }}
              title="Next program"
            >
              UP
            </button>
            <span class="hw-web-title">ENGINE</span>
            <button
              type="button"
              class={`hw-web-btn hw-web-toggle${engineMode() === 'algo' ? ' is-on' : ''}`}
              onClick={() => {
                ensureCtx()
                setEngineMode('algo')
              }}
              aria-pressed={engineMode() === 'algo'}
              title="Clean-room algorithmic emulation"
            >
              ALGO
            </button>
            <button
              type="button"
              class={`hw-web-btn hw-web-toggle${engineMode() === 'convol' ? ' is-on' : ''}`}
              onClick={() => {
                ensureCtx()
                setEngineMode('convol')
              }}
              aria-pressed={engineMode() === 'convol'}
              title="Measured hardware impulse responses"
            >
              CONVOL
            </button>
          </div>
        </div>
      </div>

      <audio
        ref={(el) => {
          fileEl = el
          el.addEventListener('timeupdate', () => setCurTime(el.currentTime))
          el.addEventListener('loadedmetadata', () => setDuration(el.duration || 0))
          el.addEventListener('play', () => setPlaying(true))
          el.addEventListener('pause', () => setPlaying(false))
          el.addEventListener('ended', () => setPlaying(false))
        }}
        preload="auto"
        loop={loop()}
      />

      <section class="mv2-panel" aria-label="source and transport">
        <div class="mv2-source-row">
          <span class="hw-web-title">SOURCE</span>
          <button
            type="button"
            class={`hw-web-btn hw-web-toggle${sourceKind() === 'file' ? ' is-on' : ''}`}
            onClick={() => {
              stopMic()
              setSourceKind('file')
            }}
            aria-pressed={sourceKind() === 'file'}
          >
            FILE
          </button>
          <button
            type="button"
            class={`hw-web-btn hw-web-toggle${sourceKind() === 'mic' ? ' is-on' : ''}`}
            onClick={() => void startMic()}
            aria-pressed={sourceKind() === 'mic'}
          >
            MICROPHONE
          </button>
          <label class="mv2-file-btn">
            load file
            <input
              type="file"
              accept="audio/*,.wav,.mp3,.ogg,.opus,.flac,.m4a"
              hidden
              onChange={(e) => {
                const file = e.currentTarget.files?.[0]
                if (file) setFile(file)
                e.currentTarget.value = ''
              }}
            />
          </label>
          <Show when={audioInputs().length > 1 && sourceKind() === 'mic'}>
            <select
              class="mv2-select"
              value={selectedInput()}
              onChange={(e) => {
                setSelectedInput(e.currentTarget.value)
                if (micActive()) void startMic()
              }}
              aria-label="input device"
            >
              <option value="">default input</option>
              <For each={audioInputs()}>
                {(device, i) => <option value={device.deviceId}>{device.label || `input ${i() + 1}`}</option>}
              </For>
            </select>
          </Show>
        </div>

        <div class="mv2-transport">
          <button type="button" class="shop-btn" onClick={() => void togglePlay()} disabled={sourceKind() === 'mic'}>
            {playing() ? 'pause' : 'play'}
          </button>
          <button
            type="button"
            class={`shop-btn${loop() ? ' is-active' : ''}`}
            onClick={() => setLoop((v) => !v)}
            aria-pressed={loop()}
          >
            loop
          </button>
          <span class="mv2-time">{fmtTime(curTime())}</span>
          <input
            type="range"
            class="mv2-seek"
            min="0"
            max={duration() || 0}
            step="0.1"
            value={curTime()}
            disabled={sourceKind() === 'mic' || !duration()}
            onInput={(e) => seek(Number(e.currentTarget.value))}
            aria-label="seek"
          />
          <span class="mv2-time">{fmtTime(duration())}</span>
        </div>
        <p class="mv2-file-name">{fileName() || 'no file loaded. drop an audio file here or press load file.'}</p>

        <div class="mv2-source-row">
          <span class="hw-web-title">OUTPUT</span>
          <button
            type="button"
            class={`hw-web-btn hw-web-toggle${monitor() ? ' is-on' : ''}`}
            onClick={() => {
              const ac = ensureCtx()
              if (!ac || !monitorGain) return
              const next = !monitor()
              setMonitor(next)
              monitorGain.gain.setTargetAtTime(next ? 1 : 0, ac.currentTime, 0.03)
            }}
            aria-pressed={monitor()}
            title="Hear the dry input signal alongside the effect"
          >
            MONITOR INPUT
          </button>
          <Show when={canSetSink && audioOutputs().length > 0}>
            <select
              class="mv2-select"
              value={selectedOutput()}
              onChange={(e) => void applyOutputDevice(e.currentTarget.value)}
              aria-label="output device"
            >
              <option value="">default output</option>
              <For each={audioOutputs()}>
                {(device, i) => <option value={device.deviceId}>{device.label || `output ${i() + 1}`}</option>}
              </For>
            </select>
          </Show>
          <button type="button" class="shop-btn" onClick={() => void refreshDevices()}>
            refresh devices
          </button>
        </div>

        <Show when={error()}>
          <p class="mv2-error">{error()}</p>
        </Show>
        <p class="mv2-hint">
          Route computer audio here on Linux with PipeWire: pick the virtual cable or loopback
          device as the microphone input. On Windows and macOS pick the virtual audio cable the
          same way. Turn MONITOR INPUT on to hear the dry signal next to the effect.
        </p>
      </section>
    </article>
  )
}
