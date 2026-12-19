import { Show, createEffect, createSignal, onCleanup } from 'solid-js'
import { MidiverbGear } from '@/components/midiverb-gear'
import { Slider } from '@/components/ui/slider'
import { UiSelect } from '@/components/ui-select'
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

export function MidiverbPage(_props: { lang: Lang }) {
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
  const inputOptions = () => [
    { value: '', label: 'default input' },
    ...audioInputs().map((device, i) => ({
      value: device.deviceId,
      label: device.label || `input ${i + 1}`,
    })),
  ]
  const outputOptions = () => [
    { value: '', label: 'default output' },
    ...audioOutputs().map((device, i) => ({
      value: device.deviceId,
      label: device.label || `output ${i + 1}`,
    })),
  ]
  const toggleBtn = (on: boolean) => `mv2-btn mv2-toggle${on ? ' is-on' : ''}`

  return (
    <article
      class={`mv2-page${dragOver() ? ' is-over' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragOver(false)
        const file = e.dataTransfer?.files?.[0]
        if (file) setFile(file)
      }}
    >
      <header class="mv2-head">
        <h1>alesis midiverb ii web</h1>
        <p class="mv2-intro">
          full alesis midiverb ii rack in your browser. load a file or feed audio through a microphone or virtual cable.
        </p>
      </header>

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

      <section class="mv2-panel mv2-rack" aria-label="midiverb ii rack">
        <div class="mv2-rack-gear">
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
        </div>
        <div class="mv2-rack-foot">
          <div class="mv2-program">
            <span class="mv2-label">program</span>
            <b class="mv2-program-num">{String(program()).padStart(2, '0')}</b>
            <span class="mv2-program-name">{progInfo().name}</span>
            <em class="mv2-program-bank">{progInfo().bank}</em>
            <Show when={engineMode() === 'convol' && !midiverbIrAvailable(program())}>
              <em class="mv2-fallback">algo fallback</em>
            </Show>
          </div>
          <div class="mv2-btn-group" role="group" aria-label="power and engine">
            <button
              type="button"
              class={toggleBtn(enabled())}
              onClick={() => {
                ensureCtx()
                setEnabled((v) => !v)
              }}
              aria-pressed={enabled()}
            >
              power
            </button>
            <button
              type="button"
              class="mv2-btn"
              onClick={() => {
                ensureCtx()
                stepProgram(-1)
              }}
              title="Previous program"
            >
              down
            </button>
            <button
              type="button"
              class="mv2-btn"
              onClick={() => {
                ensureCtx()
                stepProgram(1)
              }}
              title="Next program"
            >
              up
            </button>
            <button
              type="button"
              class={toggleBtn(engineMode() === 'algo')}
              onClick={() => {
                ensureCtx()
                setEngineMode('algo')
              }}
              aria-pressed={engineMode() === 'algo'}
              title="Clean-room algorithmic emulation"
            >
              algo
            </button>
            <button
              type="button"
              class={toggleBtn(engineMode() === 'convol')}
              onClick={() => {
                ensureCtx()
                setEngineMode('convol')
              }}
              aria-pressed={engineMode() === 'convol'}
              title="Measured hardware impulse responses"
            >
              convol
            </button>
          </div>
        </div>
      </section>

      <section class="mv2-panel" aria-label="source and transport">
        <div class="mv2-row">
          <span class="mv2-label">source</span>
          <button
            type="button"
            class={toggleBtn(sourceKind() === 'file')}
            onClick={() => {
              stopMic()
              setSourceKind('file')
            }}
            aria-pressed={sourceKind() === 'file'}
          >
            file
          </button>
          <button
            type="button"
            class={toggleBtn(sourceKind() === 'mic')}
            onClick={() => void startMic()}
            aria-pressed={sourceKind() === 'mic'}
          >
            microphone
          </button>
          <label
            class="mv2-btn mv2-file-btn"
            tabIndex={0}
            role="button"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                e.currentTarget.querySelector('input')?.click()
              }
            }}
          >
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
            <UiSelect
              modelValue={selectedInput()}
              options={inputOptions()}
              ariaLabel="input device"
              onChange={(value) => {
                setSelectedInput(value)
                if (micActive()) void startMic()
              }}
            />
          </Show>
        </div>

        <div class="mv2-transport">
          <button
            type="button"
            class="mv2-btn mv2-btn-primary"
            onClick={() => void togglePlay()}
            disabled={sourceKind() === 'mic'}
          >
            {playing() ? 'pause' : 'play'}
          </button>
          <button
            type="button"
            class={toggleBtn(loop())}
            onClick={() => setLoop((v) => !v)}
            aria-pressed={loop()}
          >
            loop
          </button>
          <span class="mv2-time">{fmtTime(curTime())}</span>
          <Slider
            class="mv2-seek"
            min={0}
            max={duration() || 0}
            step={0.1}
            value={curTime()}
            disabled={sourceKind() === 'mic' || !duration()}
            onChange={seek}
            ariaLabel="seek"
          />
          <span class="mv2-time">{fmtTime(duration())}</span>
        </div>
        <p class="mv2-file-name">{fileName() || 'no file loaded'}</p>
      </section>

      <section class="mv2-panel" aria-label="output">
        <div class="mv2-row">
          <span class="mv2-label">output</span>
          <button
            type="button"
            class={toggleBtn(monitor())}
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
            monitor input
          </button>
          <Show when={canSetSink && audioOutputs().length > 0}>
            <UiSelect
              modelValue={selectedOutput()}
              options={outputOptions()}
              ariaLabel="output device"
              onChange={(value) => void applyOutputDevice(value)}
            />
          </Show>
          <button type="button" class="mv2-btn" onClick={() => void refreshDevices()}>
            refresh devices
          </button>
        </div>
        <p class="mv2-hint">for computer audio pick a loopback or virtual cable input; monitor input plays the dry signal.</p>
        <Show when={error()}>
          <p class="mv2-error">{error()}</p>
        </Show>
      </section>
    </article>
  )
}
