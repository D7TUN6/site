import { createSignal, For, Show, onMount, onCleanup } from 'solid-js'
import { X, SlidersHorizontal, Radio, Sparkles, type Settings2, Search, RotateCcw, SkipForward } from 'lucide-solid'
import { DimensionCPedal } from './dimension-c-pedal'
import { BiscuitGear } from './biscuit-gear'
import { MidiverbGear } from './midiverb-gear'
import { SpaceEchoGear } from './space-echo-gear'
import { getLocaleDictionarySync, t as tt } from '@/lib/i18n'
import {
  getAudioEngine,
  EQ_FREQUENCIES,
  type EqPresetName,
  type Quality,
  type ProfileFilter,
  type CassetteType,
  type DeckType,
  type BiscuitFilterMode,
  type BiscuitBrain,
  type PatchNodeId,
  type PatchRoute,
} from '@/lib/audio/audio-engine'
import { getMidiverbProgram } from '@/lib/audio/midiverb-programs'
import { midiverbIrAvailable } from '@/lib/audio/midiverb-irs'
import type { Lang } from '@/types/content'

import { toErrorMessage } from '@/lib/async-state'
type Tab = 'quality' | 'equalizer' | 'effects'

type EqSearchResult = { brand: string; model: string; path: string }

const QUALITY_OPTIONS: { value: Quality; label: string; desc: string }[] = [
  { value: 'extreme_lobit', label: 'Extreme Lo-bit', desc: '32kbps mono // extreme compression' },
  { value: 'low', label: 'Low', desc: '64kbps // minimal bandwidth' },
  { value: 'medium', label: 'Medium', desc: '128kbps // balanced' },
  { value: 'high', label: 'High', desc: '192kbps // high fidelity' },
  { value: 'superb', label: 'Superb', desc: 'Lossless FLAC' },
]

const EQ_PRESET_OPTIONS: { value: EqPresetName; label: string }[] = [
  { value: 'techno', label: 'Techno' },
  { value: 'enhanced-bass', label: 'Enhanced Bass' },
  { value: 'enhanced-bass-treble', label: 'Bass + Treble' },
  { value: 'enhanced-treble', label: 'Enhanced Treble' },
  { value: 'd7tun6-low-mid-scoop', label: 'D7TUN6 Low Mid Scoop' },
  { value: 'laptop-speakers', label: 'Laptop Speakers' },
  { value: 'live', label: 'Live' },
  { value: 'large-hall', label: 'Large Hall' },
  { value: 'manual', label: 'Manual' },
]

const CASSETTE_OPTIONS: { value: CassetteType; label: string; desc: string }[] = [
  { value: 'type_i', label: 'Type I', desc: 'Normal // warm, low headroom' },
  { value: 'type_ii', label: 'Type II', desc: 'Chrome // brighter, lower noise' },
  { value: 'type_iii', label: 'Type III', desc: 'Ferro-Chrome // mid emphasis' },
  { value: 'type_iv', label: 'Type IV', desc: 'Metal // highest fidelity' },
]

const DECK_OPTIONS: { value: DeckType; label: string; desc: string }[] = [
  { value: 'chinese_walkman', label: 'Chinese Walkman', desc: '$15 no-name // extreme wow & hiss' },
  { value: 'tanashin', label: 'Tanashin', desc: '90s boombox OEM // worn mechanism' },
  { value: 'technics', label: 'Technics', desc: 'Hi-Fi standard // quartz lock' },
  { value: 'nakamichi', label: 'Nakamichi', desc: 'Reference Dragon // dual capstan' },
]

const TAB_ICONS: Record<Tab, typeof Settings2> = {
  quality: Radio,
  equalizer: SlidersHorizontal,
  effects: Sparkles,
}

function formatFreq(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`
}

type DeviceId = 'biscuit' | 'dimension' | 'spaceEcho' | 'midiverb'

const DEVICES: { id: DeviceId; name: string; model: string; color: string }[] = [
  { id: 'biscuit', name: 'OTO Biscuit', model: '8-bit + analogue filter', color: 'biscuit' },
  { id: 'dimension', name: 'DC-2W', model: 'Dimension C', color: 'dimension' },
  { id: 'spaceEcho', name: 'RE-201', model: 'Space Echo', color: 'space' },
  { id: 'midiverb', name: 'Midiverb II', model: 'Digital reverb', color: 'midiverb' },
]

const DC_MODE_LABELS = ['1', '2', '3', '4', '1+2', '1+3', '1+4', '2+3', '2+4', '3+4']

const SPACE_ECHO_MODES = [
  'Head 1',
  'Head 2',
  'Head 3',
  'Heads 2+3',
  'Head 1 + Reverb',
  'Head 2 + Reverb',
  'Head 3 + Reverb',
  'Heads 1+2 + Reverb',
  'Heads 2+3 + Reverb',
  'Heads 1+3 + Reverb',
  'All heads + Reverb',
  'Reverb only',
]

const BISCUIT_FILTERS: { value: BiscuitFilterMode; label: string; color: string }[] = [
  { value: 'lp', label: 'LP', color: 'green' },
  { value: 'bp', label: 'BP', color: 'yellow' },
  { value: 'hp', label: 'HP', color: 'red' },
]

const BISCUIT_BRAINS: { value: BiscuitBrain; label: string }[] = [
  { value: 'wave', label: 'Wave' },
  { value: 'delay', label: 'Delay' },
  { value: 'pitch', label: 'Pitch' },
  { value: 'step', label: 'Step' },
]


function WebSlider(props: {
  label: string
  value: number
  display?: string
  onChange: (value: number) => void
}) {
  return (
    <label class="hw-web-slider">
      <span class="hw-web-slider-head">
        <span>{props.label}</span>
        <b>{props.display ?? percent(props.value)}</b>
      </span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={props.value}
        aria-label={props.label}
        onInput={(e) => props.onChange(Number(e.currentTarget.value))}
      />
    </label>
  )
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`
}

// ── Patch cable canvas ──

const PATCH_MODULE_WIDTH = 680
const PATCH_HEADER_HEIGHT = 58
const PATCH_ENDPOINT_WIDTH = 154
const PATCH_ENDPOINT_HEIGHT = 96
const PATCH_JACK_INSET = 29
const PATCH_ENDPOINT_INSET = 34
const PATCH_LAYOUT_KEY = 'd7tun6-hw-patch-layout'

type PatchPoint = { x: number; y: number }
type PatchCanvasView = { x: number; y: number; zoom: number }

const DEFAULT_PATCH_POSITIONS: Record<PatchNodeId, PatchPoint> = {
  input: { x: 20, y: 340 },
  biscuit: { x: 200, y: 0 },
  dimension: { x: 200, y: 820 },
  spaceEcho: { x: 940, y: 0 },
  midiverb: { x: 820, y: 820 },
  output: { x: 1700, y: 1080 },
}

const DEFAULT_PATCH_VIEW: PatchCanvasView = { x: 14, y: 12, zoom: 0.5 }

function loadPatchLayout(): { positions: Record<PatchNodeId, PatchPoint>; view: PatchCanvasView } {
  const positions = { ...DEFAULT_PATCH_POSITIONS }
  let view = { ...DEFAULT_PATCH_VIEW }
  try {
    const raw = localStorage.getItem(PATCH_LAYOUT_KEY)
    if (!raw) return { positions, view }
    const saved = JSON.parse(raw) as {
      positions?: Partial<Record<PatchNodeId, PatchPoint>>
      view?: Partial<PatchCanvasView>
    }
    for (const id of Object.keys(positions) as PatchNodeId[]) {
      const point = saved.positions?.[id]
      if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
        positions[id] = { x: point.x, y: point.y }
      }
    }
    const legacyDefaultLayout = (Object.keys(DEFAULT_PATCH_POSITIONS) as PatchNodeId[]).every((id) =>
      id === 'output'
        ? positions.output.x === 1700 && positions.output.y === 960
        : positions[id].x === DEFAULT_PATCH_POSITIONS[id].x &&
          positions[id].y === DEFAULT_PATCH_POSITIONS[id].y,
    )
    if (legacyDefaultLayout) positions.output = { ...DEFAULT_PATCH_POSITIONS.output }
    if (
      saved.view &&
      Number.isFinite(saved.view.x) &&
      Number.isFinite(saved.view.y) &&
      Number.isFinite(saved.view.zoom)
    ) {
      view = {
        x: saved.view.x as number,
        y: saved.view.y as number,
        zoom: Math.max(0.16, Math.min(2, saved.view.zoom as number)),
      }
    }
  } catch {
    console.warn('Failed to load hardware patch layout')
  }
  return { positions, view }
}

export function AudioSettingsPanel(props: { onClose: () => void; lang?: Lang }) {
  const engine = getAudioEngine()
  const STORAGE_KEY = 'd7tun6-audio-settings'
  const STORAGE_TAB_KEY = 'd7tun6-audio-settings-tab'
  const localeDictionary = () => (props.lang ? getLocaleDictionarySync(props.lang) : null)
  const translateAudio = (key: string, fallback: string) => tt(localeDictionary()?.audio, key, fallback)

  const savedTab = (() => {
    try {
      const v = localStorage.getItem(STORAGE_TAB_KEY)
      if (v === 'quality' || v === 'equalizer' || v === 'effects') return v as Tab
    } catch {
      console.warn('Failed to read saved audio settings tab')
    }
    return 'equalizer' as Tab
  })()
  const [activeTab, setActiveTab] = createSignal<Tab>(savedTab)
  const [engineState, setEngineState] = createSignal(engine.state)
  const initialPatchLayout = loadPatchLayout()
  const [modulePositions, setModulePositions] =
    createSignal<Record<PatchNodeId, PatchPoint>>(initialPatchLayout.positions)
  const [canvasView, setCanvasView] = createSignal<PatchCanvasView>(initialPatchLayout.view)
  const [pendingWire, setPendingWire] = createSignal<{ from: PatchNodeId; point: PatchPoint } | null>(null)
  let viewportRef: HTMLDivElement | undefined
  let endPointerDrag: (() => void) | null = null
  let layoutPersistTimer: number | null = null
  const [mvEntry, setMvEntry] = createSignal('')
  const [mvMode, setMvMode] = createSignal<'prgm' | 'patch' | 'chan'>('prgm')
  const [mvPatchSlot, setMvPatchSlot] = createSignal(-1)
  const [mvChannel, setMvChannel] = createSignal(1)
  const [mvPatchMap, setMvPatchMap] = createSignal<number[]>(Array.from({ length: 32 }, (_, i) => i + 1))
  const [vuAngle, setVuAngle] = createSignal(-34)
  const [vuPeak, setVuPeak] = createSignal(false)
  let vuNode: { analyser: AnalyserNode; disconnect: () => void } | null = null
  let vuRaf = 0
  let vuSamples: Float32Array<ArrayBuffer> | null = null
  let vuLevel = 0
  let vuPeakUntil = 0
  let vuLastFrame = 0
  const [mvOvld, setMvOvld] = createSignal(false)
  let ovldNode: { analyser: AnalyserNode; disconnect: () => void } | null = null
  let ovldSamples: Float32Array<ArrayBuffer> | null = null
  let ovldUntil = 0

  const vuAngleFor = (level: number) => -34 + level * 52

  const releaseVuNode = () => {
    vuNode?.disconnect()
    vuNode = null
  }

  const resetVu = () => {
    if (vuLevel !== 0) {
      vuLevel = 0
      setVuAngle(vuAngleFor(0))
    }
    if (vuPeak()) setVuPeak(false)
    vuPeakUntil = 0
  }

  const updateVu = (now: number, dt: number) => {
    if (!isDeviceOn('spaceEcho')) {
      resetVu()
      return
    }

    if (!vuNode || vuNode.analyser.context.state === 'closed') {
      releaseVuNode()
      vuNode = engine.createSpaceEchoAnalyser()
      vuSamples = null
      if (!vuNode) {
        resetVu()
        return
      }
    }

    const analyser = vuNode.analyser
    // Pausing suspends the AudioContext, which freezes the analyser on its
    // last buffer. Treat a non-running context as silence so the needle rests.
    if (analyser.context.state !== 'running') {
      resetVu()
      return
    }
    if (!vuSamples || vuSamples.length !== analyser.fftSize) {
      vuSamples = new Float32Array(analyser.fftSize)
    }
    analyser.getFloatTimeDomainData(vuSamples)

    let sum = 0
    let peak = 0
    for (let i = 0; i < vuSamples.length; i++) {
      const v = vuSamples[i]
      sum += v * v
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
    }
    const rms = Math.sqrt(sum / vuSamples.length)
    const db = rms > 2e-3 ? 20 * Math.log10(rms) : -100
    const target = Math.max(0, Math.min(1, (db + 40) / 43))
    const coeff = target > vuLevel ? 1 - Math.exp(-dt / 0.02) : 1 - Math.exp(-dt / 0.26)
    vuLevel += (target - vuLevel) * coeff
    if (target === 0 && vuLevel < 0.002) vuLevel = 0
    setVuAngle(vuAngleFor(vuLevel))

    // Only light PEAK for signal that clears the same noise gate as the
    // needle, so hiss or static spikes cannot flash the LED on silence.
    if (target > 0 && peak >= 0.6) vuPeakUntil = now + 260
    const peakOn = vuPeakUntil > now
    if (peakOn !== vuPeak()) setVuPeak(peakOn)
  }

  const releaseOvldNode = () => {
    ovldNode?.disconnect()
    ovldNode = null
  }

  const resetOvld = () => {
    ovldUntil = 0
    if (mvOvld()) setMvOvld(false)
  }

  const updateOvld = (now: number) => {
    if (!isDeviceOn('midiverb')) {
      releaseOvldNode()
      resetOvld()
      return
    }

    if (!ovldNode || ovldNode.analyser.context.state === 'closed') {
      releaseOvldNode()
      ovldNode = engine.createMidiverbAnalyser()
      ovldSamples = null
      if (!ovldNode) {
        resetOvld()
        return
      }
    }

    const analyser = ovldNode.analyser
    if (analyser.context.state !== 'running') {
      resetOvld()
      return
    }
    if (!ovldSamples || ovldSamples.length !== analyser.fftSize) {
      ovldSamples = new Float32Array(analyser.fftSize)
    }
    analyser.getFloatTimeDomainData(ovldSamples)

    // The lamp is a clip indicator: only peaks within a hair of full scale
    // count, so ordinary programme material never touches it.
    let peak = 0
    for (let i = 0; i < ovldSamples.length; i++) {
      const v = ovldSamples[i]
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
    }
    if (peak >= 0.92) ovldUntil = now + 140
    const on = ovldUntil > now
    if (on !== mvOvld()) setMvOvld(on)
  }

  const vuFrame = (now: number) => {
    vuRaf = requestAnimationFrame(vuFrame)
    const dt = vuLastFrame ? Math.min(0.1, (now - vuLastFrame) / 1000) : 1 / 60
    vuLastFrame = now
    updateVu(now, dt)
    updateOvld(now)
  }


  const [eqSearchQuery, setEqSearchQuery] = createSignal('')
  const [eqSearchResults, setEqSearchResults] = createSignal<EqSearchResult[]>([])
  const [eqSearching, setEqSearching] = createSignal(false)
  const [eqSearchOpen, setEqSearchOpen] = createSignal(false)
  const [eqSearchError, setEqSearchError] = createSignal<string | null>(null)
  let searchTimer: number | null = null
  let searchInputRef: HTMLInputElement | undefined
  let searchBoxRef: HTMLDivElement | undefined

  let unsub: (() => void) | null = null
  onMount(() => {
    unsub = engine.subscribe((state) => {
      setEngineState(state)
      const toSave = {
        quality: state.quality,
        eqPreset: state.eqPreset,
        eqGains: state.eqGains,
        autoEqModel: state.autoEqModel,
        autoEqFilters: state.autoEqFilters,
        tapeEnabled: state.tapeEnabled,
        tapeSaturation: state.tapeSaturation,
        cassetteType: state.cassetteType,
        tapeBias: state.tapeBias,
        tapeNoise: state.tapeNoise,
        tapeWow: state.tapeWow,
        tapeFlutter: state.tapeFlutter,
        deckMechanism: state.deckMechanism,
        tanashinWear: state.tanashinWear,
        dolbyC: state.dolbyC,
        dimensionCEnabled: state.dimensionCEnabled,
        dimensionCVariant: state.dimensionCVariant,
        dimensionCMode: state.dimensionCMode,
        dimensionCLevel: state.dimensionCLevel,
        dimensionCDepth: state.dimensionCDepth,
        spaceEchoEnabled: state.spaceEchoEnabled,
        spaceEchoMode: state.spaceEchoMode,
        spaceEchoRate: state.spaceEchoRate,
        spaceEchoIntensity: state.spaceEchoIntensity,
        spaceEchoBass: state.spaceEchoBass,
        spaceEchoTreble: state.spaceEchoTreble,
        spaceEchoEchoVolume: state.spaceEchoEchoVolume,
        spaceEchoReverbVolume: state.spaceEchoReverbVolume,
        spaceEchoStereo: state.spaceEchoStereo,
        midiverbEnabled: state.midiverbEnabled,
        midiverbMode: state.midiverbMode,
        midiverbProgram: state.midiverbProgram,
        midiverbInput: state.midiverbInput,
        midiverbMix: state.midiverbMix,
        midiverbOutput: state.midiverbOutput,
        biscuitEnabled: state.biscuitEnabled,
        biscuitDrive: state.biscuitDrive,
        biscuitClock: state.biscuitClock,
        biscuitNaked: state.biscuitNaked,
        biscuitDressed: state.biscuitDressed,
        biscuitFreq: state.biscuitFreq,
        biscuitQ: state.biscuitQ,
        biscuitFilter: state.biscuitFilter,
        biscuitBits: state.biscuitBits,
        biscuitInvert: state.biscuitInvert,
        biscuitBrain: state.biscuitBrain,
        biscuitBrainOn: state.biscuitBrainOn,
        biscuitBrainAmount: state.biscuitBrainAmount,
        biscuitBrainRate: state.biscuitBrainRate,
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave))
    })
  })
  onCleanup(() => {
    unsub?.()
    endPointerDrag?.()
    if (layoutPersistTimer != null) window.clearTimeout(layoutPersistTimer)
    if (searchTimer != null) clearTimeout(searchTimer)
  })



  const selectedPreset = () => engineState().eqPreset
  const eqGains = () => engineState().eqGains
  const autoEqModel = () => engineState().autoEqModel
  const hasAutoEq = () => autoEqModel() !== null
  const deck = () => engineState().deckMechanism
  const tapeOn = () => engineState().tapeEnabled

  const isDeviceOn = (id: DeviceId): boolean => {
    const s = engineState()
    return id === 'biscuit'
      ? s.biscuitEnabled
      : id === 'dimension'
        ? s.dimensionCEnabled
        : id === 'spaceEcho'
          ? s.spaceEchoEnabled
          : s.midiverbEnabled
  }

  function toggleDevice(id: DeviceId) {
    const on = !isDeviceOn(id)
    if (id === 'biscuit') engine.setBiscuitEnabled(on)
    else if (id === 'dimension') engine.setDimensionCEnabled(on)
    else if (id === 'spaceEcho') engine.setSpaceEchoEnabled(on)
    else engine.setMidiverbEnabled(on)
  }

  // ── Patch canvas interaction ──

  function persistPatchLayout(view = canvasView(), positions = modulePositions()) {
    try {
      localStorage.setItem(PATCH_LAYOUT_KEY, JSON.stringify({ positions, view }))
    } catch {
      console.warn('Failed to persist hardware patch layout')
    }
  }

  function persistPatchLayoutSoon() {
    if (layoutPersistTimer != null) window.clearTimeout(layoutPersistTimer)
    layoutPersistTimer = window.setTimeout(() => {
      layoutPersistTimer = null
      persistPatchLayout()
    }, 220)
  }

  function moduleStyle(id: PatchNodeId): string {
    const point = modulePositions()[id]
    return `left:${point.x}px;top:${point.y}px`
  }

  function toWorld(clientX: number, clientY: number): PatchPoint {
    const rect = viewportRef?.getBoundingClientRect()
    const view = canvasView()
    if (!rect) return { x: 0, y: 0 }
    return {
      x: (clientX - rect.left - view.x) / view.zoom,
      y: (clientY - rect.top - view.y) / view.zoom,
    }
  }

  function jackAnchor(node: PatchNodeId, side: 'in' | 'out'): PatchPoint {
    const point = modulePositions()[node]
    if (node === 'input') {
      return { x: point.x + PATCH_ENDPOINT_WIDTH - PATCH_ENDPOINT_INSET, y: point.y + PATCH_ENDPOINT_HEIGHT / 2 }
    }
    if (node === 'output') {
      return { x: point.x + PATCH_ENDPOINT_INSET, y: point.y + PATCH_ENDPOINT_HEIGHT / 2 }
    }
    return side === 'out'
      ? { x: point.x + PATCH_MODULE_WIDTH - PATCH_JACK_INSET, y: point.y + PATCH_HEADER_HEIGHT / 2 }
      : { x: point.x + PATCH_JACK_INSET, y: point.y + PATCH_HEADER_HEIGHT / 2 }
  }

  function cablePath(from: PatchPoint, to: PatchPoint): string {
    const bend = Math.max(70, Math.abs(to.x - from.x) * 0.45)
    return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
  }

  function wirePath(route: PatchRoute): string {
    return cablePath(jackAnchor(route.from, 'out'), jackAnchor(route.to, 'in'))
  }

  function pendingPath(wire: { from: PatchNodeId; point: PatchPoint }): string {
    return cablePath(jackAnchor(wire.from, 'out'), wire.point)
  }

  function setZoomAt(factor: number, clientX?: number, clientY?: number) {
    const rect = viewportRef?.getBoundingClientRect()
    if (!rect) return
    const view = canvasView()
    const px = clientX == null ? rect.width / 2 : clientX - rect.left
    const py = clientY == null ? rect.height / 2 : clientY - rect.top
    const worldX = (px - view.x) / view.zoom
    const worldY = (py - view.y) / view.zoom
    const zoom = Math.max(0.16, Math.min(1.8, view.zoom * factor))
    setCanvasView({ x: px - worldX * zoom, y: py - worldY * zoom, zoom })
    persistPatchLayoutSoon()
  }

  function fitCanvas() {
    const viewport = viewportRef
    if (!viewport) return
    const modules = Array.from(viewport.querySelectorAll<HTMLElement>('[data-patch-module]'))
    if (modules.length === 0) return
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const module of modules) {
      minX = Math.min(minX, module.offsetLeft)
      minY = Math.min(minY, module.offsetTop)
      maxX = Math.max(maxX, module.offsetLeft + module.offsetWidth)
      maxY = Math.max(maxY, module.offsetTop + module.offsetHeight)
    }
    const width = Math.max(1, maxX - minX)
    const height = Math.max(1, maxY - minY)
    const zoom = Math.max(0.16, Math.min(1.4, Math.min(viewport.clientWidth / width, viewport.clientHeight / height) * 0.92))
    setCanvasView({
      x: (viewport.clientWidth - width * zoom) / 2 - minX * zoom,
      y: (viewport.clientHeight - height * zoom) / 2 - minY * zoom,
      zoom,
    })
    persistPatchLayoutSoon()
  }

  function handleCanvasWheel(event: WheelEvent) {
    event.preventDefault()
    const factor = Math.exp(-event.deltaY * 0.0015)
    setZoomAt(factor, event.clientX, event.clientY)
  }

  function beginPan(event: PointerEvent) {
    if (event.button !== 0) return
    const target = event.target as HTMLElement | null
    if (target?.closest('[data-patch-module], .hw-patch-wire-hit')) return
    event.preventDefault()
    endPointerDrag?.()
    const start = { clientX: event.clientX, clientY: event.clientY, x: canvasView().x, y: canvasView().y }
    let moved = false
    const move = (moveEvent: PointerEvent) => {
      moved = true
      setCanvasView({
        ...canvasView(),
        x: start.x + moveEvent.clientX - start.clientX,
        y: start.y + moveEvent.clientY - start.clientY,
      })
    }
    const up = () => {
      endPointerDrag = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (moved) persistPatchLayout()
    }
    endPointerDrag = up
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function beginModuleDrag(id: PatchNodeId, event: PointerEvent) {
    if (event.button !== 0) return
    if ((event.target as HTMLElement | null)?.closest('button, input, .hw-patch-jack, [role="button"], [role="switch"], [role="slider"]')) return
    event.preventDefault()
    event.stopPropagation()
    endPointerDrag?.()
    const origin = modulePositions()[id]
    const startX = event.clientX
    const startY = event.clientY
    const move = (moveEvent: PointerEvent) => {
      const zoom = canvasView().zoom
      setModulePositions((previous) => ({
        ...previous,
        [id]: {
          x: origin.x + (moveEvent.clientX - startX) / zoom,
          y: origin.y + (moveEvent.clientY - startY) / zoom,
        },
      }))
    }
    const up = () => {
      endPointerDrag = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      persistPatchLayout()
    }
    endPointerDrag = up
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function beginConnection(from: PatchNodeId, event: PointerEvent) {
    // Left-drag is the natural gesture (and the only one touch can produce),
    // so both buttons start a cable. A plain left click still falls through to
    // the jack's onClick disconnect handler because no cable is dropped.
    if (event.button !== 0 && event.button !== 2) return
    event.preventDefault()
    event.stopPropagation()
    endPointerDrag?.()
    setPendingWire({ from, point: toWorld(event.clientX, event.clientY) })
    const move = (moveEvent: PointerEvent) => {
      setPendingWire({ from, point: toWorld(moveEvent.clientX, moveEvent.clientY) })
    }
    const finish = (upEvent: PointerEvent) => {
      endPointerDrag = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
      if (upEvent.type === 'pointerup') {
        const element = document.elementFromPoint(upEvent.clientX, upEvent.clientY) as HTMLElement | null
        const jack = element?.closest<HTMLElement>('[data-jack-in]')
        const to = jack?.dataset.jackIn as PatchNodeId | undefined
        if (to) engine.connectPatch(from, to)
      }
      setPendingWire(null)
    }
    const cancel = () => {
      endPointerDrag = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', cancel)
      setPendingWire(null)
    }
    endPointerDrag = cancel
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', cancel)
  }

  function handleMidiverbDigit(digit: number) {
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
        engine.setMidiverbProgram(prog)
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
    engine.setMidiverbProgram(Math.max(1, Math.min(99, value || 1)))
  }

  function setMvModeAll(mode: 'prgm' | 'patch' | 'chan') {
    setMvEntry('')
    setMvPatchSlot(-1)
    setMvMode(mode)
  }

  function stepMidiverb(delta: number) {
    setMvEntry('')
    setMvMode('prgm')
    setMvPatchSlot(-1)
    const next = ((engineState().midiverbProgram - 1 + delta + 99) % 99) + 1
    engine.setMidiverbProgram(next)
  }

  function midiverbDigits(): [string, string] {
    const entry = mvEntry()
    if (entry.length > 0) return [entry[0] ?? ' ', entry[1] ?? ' ']
    const mode = mvMode()
    if (mode === 'patch') {
      const slot = mvPatchSlot() >= 0 ? mvPatchSlot() : 0
      const s = String(slot).padStart(2, '0')
      return [s[0], s[1]]
    }
    if (mode === 'chan') {
      const s = String(mvChannel()).padStart(2, '0')
      return [s[0], s[1]]
    }
    const program = String(engineState().midiverbProgram).padStart(2, '0')
    return [program[0], program[1]]
  }

  function cycleBiscuitBit(bit: number) {
    const state = engineState()
    const mask = 1 << bit
    const active = (state.biscuitBits & mask) !== 0
    const inverted = (state.biscuitInvert & mask) !== 0
    if (active && !inverted) {
      engine.setBiscuitInvert(state.biscuitInvert | mask)
    } else if (active && inverted) {
      engine.setBiscuitBits(state.biscuitBits & ~mask)
      engine.setBiscuitInvert(state.biscuitInvert & ~mask)
    } else {
      engine.setBiscuitBits(state.biscuitBits | mask)
      engine.setBiscuitInvert(state.biscuitInvert & ~mask)
    }
  }

  function cycleBiscuitFilter() {
    const index = BISCUIT_FILTERS.findIndex((f) => f.value === engineState().biscuitFilter)
    const next = BISCUIT_FILTERS[(index + 1) % BISCUIT_FILTERS.length]
    engine.setBiscuitFilter(next.value)
  }

  function selectBrain(brain: BiscuitBrain) {
    engine.setBiscuitBrain(brain)
    engine.setBiscuitBrainOn(true)
  }

  function handleEqSlider(index: number, value: number) {
    if (hasAutoEq()) return
    const gains = [...engineState().eqGains]
    gains[index] = value
    engine.setEqGains(gains)
  }

  function handlePresetChange(name: EqPresetName) {
    if (hasAutoEq() && name !== 'manual') return
    engine.setEqPreset(name)
  }

  function handleQualityChange(q: Quality) {
    engine.setQuality(q)
  }

  function formatGainLabel(gain: number): string {
    return gain > 0 ? `+${gain}` : `${gain}`
  }

  function onPointerDown(event: PointerEvent) {
    const node = event.target as Node | null
    if (!node || !searchBoxRef) return
    if (searchBoxRef.contains(node)) return
    setEqSearchOpen(false)
  }

  onMount(() => window.addEventListener('pointerdown', onPointerDown))
  onCleanup(() => window.removeEventListener('pointerdown', onPointerDown))

  onMount(() => {
    vuRaf = requestAnimationFrame(vuFrame)
  })
  onCleanup(() => {
    if (vuRaf) cancelAnimationFrame(vuRaf)
    vuRaf = 0
    releaseVuNode()
    releaseOvldNode()
  })

  async function doSearch(q: string) {
    if (!q.trim()) {
      setEqSearchResults([])
      setEqSearchOpen(false)
      setEqSearchError(null)
      return
    }
    setEqSearching(true)
    setEqSearchError(null)
    try {
      const res = await fetch(`/api/eq/search?q=${encodeURIComponent(q)}`)
      if (!res.ok) return
      const data = (await res.json()) as { results: EqSearchResult[] }
      setEqSearchResults(data.results)
      setEqSearchOpen(data.results.length > 0)
    } catch {
      console.warn('Failed to search EQ presets')
      setEqSearchResults([])
    } finally {
      setEqSearching(false)
    }
  }

  function onSearchInput(value: string) {
    setEqSearchQuery(value)
    if (searchTimer) clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => doSearch(value), 300)
  }

  async function selectAutoEqProfile(entry: EqSearchResult) {
    setEqSearchError(null)
    try {
      const res = await fetch(`/api/eq/profile?id=${encodeURIComponent(entry.path)}`)
      const data = (await res.json()) as { error?: string; detail?: string; preamp?: number; filters?: ProfileFilter[] }
      if (!res.ok) {
        setEqSearchError(data.error || data.detail || 'Failed to load profile')
        return
      }
      if (data.filters) {
        engine.applyAutoEqProfile(data.filters, data.preamp)
        engine.setAutoEqModel(`${entry.brand} ${entry.model}`)
      }
      setEqSearchQuery('')
      setEqSearchResults([])
      setEqSearchOpen(false)
    } catch (err) {
      setEqSearchError(toErrorMessage(err, 'Network error'))
    }
  }

  function resetAutoEq() {
    engine.clearAutoEqFilters()
    setEqSearchQuery('')
    setEqSearchResults([])
    setEqSearchOpen(false)
    setEqSearchError(null)
  }

  function isPresetActive(name: EqPresetName) {
    if (hasAutoEq()) return false
    return selectedPreset() === name
  }

  return (
    <div
      class={`audio-settings-panel${activeTab() === 'effects' ? ' is-effects' : ''}`}
      role="dialog"
      aria-label={translateAudio('heading', 'Audio settings')}
      tabIndex={-1}
    >
      <div class="audio-settings-head">
        <h4>{translateAudio('heading', 'Audio Settings')}</h4>
        <button
          type="button"
          onClick={() => props.onClose()}
          aria-label={translateAudio('close', 'Close audio settings')}
        >
          <X aria-hidden="true" />
        </button>
      </div>

      <div class="audio-settings-tabs" role="tablist">
        <For each={['quality', 'equalizer', 'effects'] as Tab[]}>
          {(tab) => {
            const Icon = TAB_ICONS[tab]
            return (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab() === tab}
                class={`audio-settings-tab${activeTab() === tab ? ' is-active' : ''}`}
                onClick={() => {
                  setActiveTab(tab)
                  localStorage.setItem(STORAGE_TAB_KEY, tab)
                }}
              >
                <Icon aria-hidden="true" />
                <span>
                  {tab === 'quality'
                    ? translateAudio('tabQuality', 'Quality')
                    : tab === 'equalizer'
                      ? translateAudio('tabEq', 'EQ')
                      : translateAudio('tabEffects', 'Effects')}
                </span>
              </button>
            )
          }}
        </For>
      </div>

      <div class="audio-settings-body">
        <Show when={activeTab() === 'quality'}>
          <div class="audio-settings-section">
            <For each={QUALITY_OPTIONS}>
              {(opt) => (
                <button
                  type="button"
                  class={`audio-settings-option${engineState().quality === opt.value ? ' is-selected' : ''}`}
                  onClick={() => handleQualityChange(opt.value)}
                  aria-pressed={engineState().quality === opt.value}
                >
                  <span class="audio-settings-option-label">{opt.label}</span>
                  <span class="audio-settings-option-desc">{opt.desc}</span>
                </button>
              )}
            </For>
          </div>
          <div class="audio-settings-norm-row">
            <span class="audio-settings-norm-label">{translateAudio('normalization', 'loudness normalization')}</span>
            <div class="audio-settings-norm-presets">
              {(['standard', 'loud', 'off'] as const).map((mode) => (
                <button
                  type="button"
                  class={`audio-settings-eq-preset${engineState().normalizationMode === mode ? ' is-active' : ''}`}
                  onClick={() => engine.setNormalizationMode(mode)}
                  aria-pressed={engineState().normalizationMode === mode}
                >
                  {mode === 'standard' ? 'standard (-14 lufs)' : mode === 'loud' ? 'loud (-11 lufs)' : 'off'}
                </button>
              ))}
            </div>
          </div>
        </Show>

        <Show when={activeTab() === 'equalizer'}>
          <div class="audio-settings-autoeq">
            <div class="audio-settings-autoeq-head">
              <span class="audio-settings-autoeq-label">
                {translateAudio('headphoneComp', 'Headphone Compensation (AutoEQ)')}
              </span>
              <Show when={hasAutoEq()}>
                <button
                  type="button"
                  class="audio-settings-autoeq-reset"
                  onClick={resetAutoEq}
                  aria-label={translateAudio('resetAutoEq', 'Reset AutoEQ')}
                >
                  <RotateCcw aria-hidden="true" />
                </button>
              </Show>
            </div>
            <div ref={searchBoxRef} class="audio-settings-autoeq-search">
              <Search class="audio-settings-autoeq-search-icon" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                class="audio-settings-autoeq-input"
                placeholder={translateAudio('searchHeadphones', 'Search headphone model...')}
                value={eqSearchQuery()}
                onInput={(e) => onSearchInput(e.currentTarget.value)}
                onFocus={() => {
                  if (eqSearchResults().length > 0) setEqSearchOpen(true)
                }}
                aria-label={translateAudio('searchHeadphones', 'Search headphones')}
                aria-autocomplete="list"
              />
              <Show when={eqSearching()}>
                <span class="audio-settings-autoeq-spinner" />
              </Show>
            </div>
            <Show when={eqSearchError()}>
              <div class="audio-settings-autoeq-error">{eqSearchError()}</div>
            </Show>
            <Show when={eqSearchOpen() && eqSearchResults().length > 0}>
              <div class="audio-settings-autoeq-dropdown" role="listbox">
                <For each={eqSearchResults()}>
                  {(entry) => (
                    <button
                      type="button"
                      class="audio-settings-autoeq-result"
                      onClick={() => selectAutoEqProfile(entry)}
                      role="option"
                    >
                      <span class="audio-settings-autoeq-result-brand">{entry.brand}</span>
                      <span class="audio-settings-autoeq-result-model">{entry.model}</span>
                    </button>
                  )}
                </For>
              </div>
            </Show>
            <Show when={hasAutoEq()}>
              <div class="audio-settings-autoeq-active">
                {translateAudio('autoEqLabel', 'AutoEQ')}: <strong>{autoEqModel()}</strong>
              </div>
            </Show>
          </div>

          <div class="audio-settings-eq-presets">
            <For each={EQ_PRESET_OPTIONS}>
              {(preset) => (
                <button
                  type="button"
                  class={`audio-settings-eq-preset${isPresetActive(preset.value) ? ' is-active' : ''}`}
                  onClick={() => handlePresetChange(preset.value)}
                  aria-pressed={isPresetActive(preset.value)}
                  disabled={hasAutoEq() && preset.value !== 'manual'}
                >
                  {preset.label}
                </button>
              )}
            </For>
          </div>
          <div class="audio-settings-eq-bands">
            <For each={EQ_FREQUENCIES}>
              {(freq, idx) => (
                <div class="audio-settings-eq-band">
                  <span class="audio-settings-eq-value">{formatGainLabel(eqGains()[idx()])}</span>
                  <input
                    type="range"
                    class={`audio-settings-eq-slider${hasAutoEq() ? ' is-disabled' : ''}`}
                    min="-12"
                    max="12"
                    step="0.5"
                    value={eqGains()[idx()]}
                    disabled={hasAutoEq()}
                    onInput={(e) => handleEqSlider(idx(), Number(e.currentTarget.value))}
                    aria-label={`${freq}Hz`}
                  />
                  <span class="audio-settings-eq-freq">{formatFreq(freq)}</span>
                </div>
              )}
            </For>
          </div>
        </Show>

        <Show when={activeTab() === 'effects'}>
          <div class="audio-settings-utils">
            <button
              type="button"
              class={`audio-settings-util-btn${engine.killSwitch ? ' is-danger' : ''}`}
              onClick={() => engine.toggleKillSwitch()}
              aria-pressed={engine.killSwitch}
            >
              {engine.killSwitch
                ? `${translateAudio('killSwitch', 'Kill Switch')} (ON)`
                : translateAudio('killSwitch', 'Kill Switch')}
            </button>
            <button type="button" class="audio-settings-util-btn is-danger" onClick={() => engine.panic()}>
              {translateAudio('panic', 'Panic')}
            </button>
          </div>

          <div class="hw-rack">
            <div class="hw-rack-head">
              <span class="hw-rack-title">Hardware Rack</span>
              <span class="hw-rack-sub">Drag OUT → IN to patch · click a cable or jack to disconnect</span>
            </div>

            <div class="hw-patch-toolbar">
              <div class="hw-patch-toolbar-group">
                <button type="button" class="hw-patch-tool" onClick={() => setZoomAt(1 / 1.2)} aria-label="Zoom out">
                  −
                </button>
                <span class="hw-patch-zoom">{Math.round(canvasView().zoom * 100)}%</span>
                <button type="button" class="hw-patch-tool" onClick={() => setZoomAt(1.2)} aria-label="Zoom in">
                  +
                </button>
                <button type="button" class="hw-patch-tool" onClick={fitCanvas}>
                  FIT
                </button>
              </div>
              <div class="hw-patch-toolbar-group">
                <button type="button" class="hw-patch-tool" onClick={() => engine.resetPatchRoutes()}>
                  DEFAULT PATCH
                </button>
                <button type="button" class="hw-patch-tool is-danger" onClick={() => engine.clearPatchRoutes()}>
                  CLEAR CABLES
                </button>
              </div>
            </div>

            <div
              class="hw-patch-viewport"
              ref={viewportRef}
              onPointerDown={beginPan}
              onWheel={handleCanvasWheel}
              onContextMenu={(event) => event.preventDefault()}
            >
              <div
                class="hw-patch-world"
                style={`transform: translate(${canvasView().x}px, ${canvasView().y}px) scale(${canvasView().zoom})`}
              >
                <svg class="hw-patch-wires" width="4000" height="3000" aria-hidden="true">
                  <For each={engineState().patchRoutes}>
                    {(route) => (
                      <>
                        <path class={`hw-patch-wire hw-patch-wire-${route.from}`} d={wirePath(route)} />
                        <path
                          class="hw-patch-wire-hit"
                          d={wirePath(route)}
                          onClick={() => engine.disconnectPatch(route.id)}
                        />
                      </>
                    )}
                  </For>
                  <Show when={pendingWire()}>
                    {(wire) => (
                      <path
                        class={`hw-patch-wire is-pending hw-patch-wire-${wire().from}`}
                        d={pendingPath(wire())}
                      />
                    )}
                  </Show>
                </svg>

                <div
                  class="hw-patch-module hw-patch-endpoint is-input"
                  data-patch-module="input"
                  style={moduleStyle('input')}
                  onPointerDown={(event) => beginModuleDrag('input', event)}
                >
                  <div class="hw-patch-endpoint-copy">
                    <span class="hw-patch-endpoint-label">INPUT</span>
                    <span class="hw-patch-endpoint-sub">TRACK SIGNAL</span>
                  </div>
                  <button
                    type="button"
                    class="hw-patch-jack is-out is-endpoint"
                    data-jack-out="input"
                    onPointerDown={(event) => beginConnection('input', event)}
                    onClick={() => engine.disconnectJack('input', 'out')}
                    title="Drag from here to an IN jack (left or right button). Left-click disconnects this output."
                  >
                    <span>OUT</span>
                  </button>
                </div>

                <For each={DEVICES}>
                  {(device) => (
                    <div
                      class={`hw-patch-module hw-patch-module-${device.color}`}
                      data-patch-module={device.id}
                      style={moduleStyle(device.id)}
                    >
                      <div class="hw-patch-module-head" onPointerDown={(event) => beginModuleDrag(device.id, event)}>
                        <span class={`hw-patch-led${isDeviceOn(device.id) ? ' is-on' : ''}`} />
                        <span class="hw-patch-module-id">
                          <b>{device.name}</b>
                          <small>{device.model}</small>
                        </span>
                        <button
                          type="button"
                          class={`hw-patch-power${isDeviceOn(device.id) ? ' is-on' : ''}`}
                          onClick={() => toggleDevice(device.id)}
                          aria-pressed={isDeviceOn(device.id)}
                        >
                          {isDeviceOn(device.id) ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          class="hw-patch-jack is-in"
                          data-jack-in={device.id}
                          onClick={() => engine.disconnectJack(device.id, 'in')}
                          title="Drop a cable here. Left-click disconnects this input."
                        >
                          <span>IN</span>
                        </button>
                        <button
                          type="button"
                          class="hw-patch-jack is-out"
                          data-jack-out={device.id}
                          onPointerDown={(event) => beginConnection(device.id, event)}
                          onClick={() => engine.disconnectJack(device.id, 'out')}
                          title="Drag from here to an IN jack (left or right button). Left-click disconnects this output."
                        >
                          <span>OUT</span>
                        </button>
                      </div>

                      <div class={`hw-faceplate hw-faceplate-${device.id}`}>
                        {/* ── Boss DC-2W ── */}
                        <Show when={device.id === 'dimension'}>
                <div class="hw-dc2">
                  <div
                    class="dc-drag-surface"
                    onPointerDown={(event) => {
                      if (event.pointerType !== 'touch') beginModuleDrag('dimension', event)
                    }}
                  >
                  <DimensionCPedal
                    enabled={isDeviceOn('dimension')}
                    mode={engineState().dimensionCMode}
                    variant={engineState().dimensionCVariant}
                    onMode={(m) => engine.setDimensionCMode(m)}
                    onVariant={(v) => engine.setDimensionCVariant(v)}
                    onToggle={() => toggleDevice('dimension')}
                  />
                  </div>
                  <div class="hw-dc2-under">
                    <div class="hw-dc2-combos">
                      <span class="hw-dc2-combos-head">
                        HIDDEN MODES <em>1+2 … 3+4</em>
                      </span>
                      <div class="hw-dc2-combo-grid">
                        <For each={[4, 5, 6, 7, 8, 9]}>
                          {(mode) => (
                            <button
                              type="button"
                              class={`hw-dc2-combo${engineState().dimensionCMode === mode ? ' is-active' : ''}`}
                              onClick={() => engine.setDimensionCMode(mode)}
                              aria-pressed={engineState().dimensionCMode === mode}
                            >
                              {DC_MODE_LABELS[mode]}
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                    <div class="hw-web-controls">
                      <span class="hw-web-title">MODERN TRIM</span>
                      <WebSlider
                        label="LEVEL"
                        value={engineState().dimensionCLevel}
                        onChange={(v) => engine.setDimensionCLevel(v)}
                      />
                      <WebSlider
                        label="DEPTH"
                        value={engineState().dimensionCDepth}
                        onChange={(v) => engine.setDimensionCDepth(v)}
                      />
                    </div>
                  </div>
                </div>
              </Show>

              {/* ── Alesis Midiverb II ── */}
                        <Show when={device.id === 'midiverb'}>
                <div class="hw-mv-wrap">
                  <MidiverbGear
                    input={engineState().midiverbInput}
                    mix={engineState().midiverbMix}
                    output={engineState().midiverbOutput}
                    ovld={mvOvld()}
                    signalOn={isDeviceOn('midiverb')}
                    enabled={isDeviceOn('midiverb')}
                    digits={midiverbDigits().join('')}
                    mode={mvMode()}
                    onInput={(v) => engine.setMidiverbInput(v)}
                    onMix={(v) => engine.setMidiverbMix(v)}
                    onOutput={(v) => engine.setMidiverbOutput(v)}
                    onDigit={(d) => handleMidiverbDigit(d)}
                    onPatch={() => (mvMode() === 'patch' ? setMvModeAll('prgm') : setMvModeAll('patch'))}
                    onProg={() => setMvModeAll('prgm')}
                    onChan={() => (mvMode() === 'chan' ? setMvModeAll('prgm') : setMvModeAll('chan'))}
                    onStore={() => {
                      if (mvMode() === 'patch' && mvPatchSlot() >= 0) {
                        const map = mvPatchMap().slice()
                        map[mvPatchSlot()] = engineState().midiverbProgram
                        setMvPatchMap(map)
                      }
                      setMvModeAll('prgm')
                    }}
                  />
                  <div class="hw-mv-under">
                    <div class="hw-mv-caption">
                      <span class="hw-web-title">PROGRAM</span>
                      <b class="hw-mv-caption-num">{String(engineState().midiverbProgram).padStart(2, '0')}</b>
                      <span class="hw-mv-caption-name">{getMidiverbProgram(engineState().midiverbProgram).name}</span>
                      <em>{getMidiverbProgram(engineState().midiverbProgram).bank}</em>
                      {engineState().midiverbMode === 'convol' &&
                        !midiverbIrAvailable(engineState().midiverbProgram) && (
                          <em class="hw-mv-fallback">ALGO FALLBACK</em>
                        )}
                    </div>
                    <div class="hw-mv-mode" role="group" aria-label="Midiverb engine">
                      <span class="hw-web-title">ENGINE</span>
                      <button
                        type="button"
                        class={`hw-web-btn hw-web-toggle${engineState().midiverbMode === 'algo' ? ' is-on' : ''}`}
                        onClick={() => engine.setMidiverbMode('algo')}
                        aria-pressed={engineState().midiverbMode === 'algo'}
                        title="Clean-room algorithmic emulation"
                      >
                        ALGO
                      </button>
                      <button
                        type="button"
                        class={`hw-web-btn hw-web-toggle${engineState().midiverbMode === 'convol' ? ' is-on' : ''}`}
                        onClick={() => engine.setMidiverbMode('convol')}
                        aria-pressed={engineState().midiverbMode === 'convol'}
                        title="Measured hardware impulse response"
                      >
                        CONVOL
                      </button>
                    </div>
                    <div class="hw-web-actions">
                      <button type="button" class="hw-web-btn" onClick={() => stepMidiverb(-1)}>
                        DOWN
                      </button>
                      <button type="button" class="hw-web-btn" onClick={() => stepMidiverb(1)}>
                        UP
                      </button>
                      <button
                        type="button"
                        class={`hw-web-btn hw-web-toggle${isDeviceOn('midiverb') ? ' is-on' : ''}`}
                        onClick={() => toggleDevice('midiverb')}
                        aria-pressed={isDeviceOn('midiverb')}
                      >
                        POWER
                      </button>
                    </div>
                  </div>
                </div>
              </Show>
              <Show when={device.id === 'spaceEcho'}>
                <div class="hw-re201-wrap">
                  <div
                    class="dc-drag-surface"
                    onPointerDown={(event) => {
                      if (event.pointerType !== 'touch') beginModuleDrag('spaceEcho', event)
                    }}
                  >
                    <SpaceEchoGear
                      treble={engineState().spaceEchoTreble}
                      bass={engineState().spaceEchoBass}
                      reverbVolume={engineState().spaceEchoReverbVolume}
                      rate={engineState().spaceEchoRate}
                      intensity={engineState().spaceEchoIntensity}
                      echoVolume={engineState().spaceEchoEchoVolume}
                      mode={engineState().spaceEchoMode}
                      powerOn={isDeviceOn('spaceEcho')}
                      vuAngle={vuAngle()}
                      vuPeak={vuPeak()}
                      onTreble={(v) => engine.setSpaceEchoTreble(v)}
                      onBass={(v) => engine.setSpaceEchoBass(v)}
                      onReverbVolume={(v) => engine.setSpaceEchoReverbVolume(v)}
                      onRate={(v) => engine.setSpaceEchoRate(v)}
                      onIntensity={(v) => engine.setSpaceEchoIntensity(v)}
                      onEchoVolume={(v) => engine.setSpaceEchoEchoVolume(v)}
                      onMode={(v) => engine.setSpaceEchoMode(v)}
                      onTogglePower={() => toggleDevice('spaceEcho')}
                    />
                  </div>
                  <div class="hw-re201-under">
                    <div class="hw-re201-caption">
                      <span class="hw-web-title">MODE</span>
                      <b>{engineState().spaceEchoMode}</b>
                      <span>{SPACE_ECHO_MODES[engineState().spaceEchoMode - 1]}</span>
                    </div>
                    <div class="hw-web-controls">
                      <span class="hw-web-title">STEREO WIDTH</span>
                      <WebSlider
                        label="WIDTH"
                        value={engineState().spaceEchoStereo}
                        onChange={(v) => engine.setSpaceEchoStereo(v)}
                      />
                    </div>
                  </div>
                </div>
              </Show>

              {/* ── OTO Biscuit ── */}
                        <Show when={device.id === 'biscuit'}>
                <div class="hw-biscuit-wrap">
                  <div
                    class="dc-drag-surface"
                    onPointerDown={(event) => {
                      if (event.pointerType !== 'touch') beginModuleDrag('biscuit', event)
                    }}
                  >
                  <BiscuitGear
                    drive={engineState().biscuitDrive}
                    naked={engineState().biscuitNaked}
                    dressed={engineState().biscuitDressed}
                    q={engineState().biscuitQ}
                    clock={engineState().biscuitClock}
                    freq={engineState().biscuitFreq}
                    bypassOn={isDeviceOn('biscuit')}
                    brainOn={engineState().biscuitBrainOn}
                    filter={engineState().biscuitFilter}
                    bits={engineState().biscuitBits}
                    invert={engineState().biscuitInvert}
                    onDrive={(v) => engine.setBiscuitDrive(v)}
                    onNaked={(v) => engine.setBiscuitNaked(v)}
                    onDressed={(v) => engine.setBiscuitDressed(v)}
                    onQ={(v) => engine.setBiscuitQ(v)}
                    onClock={(v) => engine.setBiscuitClock(v)}
                    onFreq={(v) => engine.setBiscuitFreq(v)}
                    onToggleBypass={() => toggleDevice('biscuit')}
                    onBrainToggle={() => engine.setBiscuitBrainOn(!engineState().biscuitBrainOn)}
                    onFilterCycle={cycleBiscuitFilter}
                    onStepCycle={cycleBiscuitBit}
                  />
                  </div>
                  <Show when={engineState().biscuitBrainOn}>
                    <div class="hw-web-controls">
                      <span class="hw-web-title">BRAIN</span>
                      <div class="hw-web-segment">
                        <For each={BISCUIT_BRAINS}>
                          {(brain) => (
                            <button
                              type="button"
                              class={engineState().biscuitBrain === brain.value ? 'is-active' : ''}
                              onClick={() => selectBrain(brain.value)}
                              aria-pressed={engineState().biscuitBrain === brain.value}
                            >
                              {brain.label}
                            </button>
                          )}
                        </For>
                      </div>
                      <WebSlider
                        label="AMOUNT"
                        value={engineState().biscuitBrainAmount}
                        onChange={(v) => engine.setBiscuitBrainAmount(v)}
                      />
                      <WebSlider
                        label="RATE"
                        value={engineState().biscuitBrainRate}
                        onChange={(v) => engine.setBiscuitBrainRate(v)}
                      />
                    </div>
                  </Show>
                </div>
              </Show>
              
                      </div>
                    </div>
                  )}
                </For>

                <div
                  class="hw-patch-module hw-patch-endpoint is-output"
                  data-patch-module="output"
                  style={moduleStyle('output')}
                  onPointerDown={(event) => beginModuleDrag('output', event)}
                >
                  <div class="hw-patch-endpoint-copy">
                    <span class="hw-patch-endpoint-label">OUTPUT</span>
                    <span class="hw-patch-endpoint-sub">EQ · DECK · TAPE</span>
                  </div>
                  <button
                    type="button"
                    class="hw-patch-jack is-in is-endpoint"
                    data-jack-in="output"
                    onClick={() => engine.disconnectJack('output', 'in')}
                    title="Drop a cable here. Left-click disconnects this input."
                  >
                    <span>IN</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <details class="hw-tape">
            <summary>
              <span class="hw-tape-title">{translateAudio('tapeEmulation', 'Tape Emulation')}</span>
              <span class={`hw-tape-status${tapeOn() ? ' is-on' : ''}`}>{tapeOn() ? 'ON' : 'OFF'}</span>
            </summary>
            <div class="hw-tape-body">
              <div class="audio-settings-effect-head">
                <span class="audio-settings-effect-label">{translateAudio('tapeEmulation', 'Tape Emulation')}</span>
                <button
                  type="button"
                  class={`audio-settings-toggle${engineState().tapeEnabled ? ' is-on' : ''}`}
                  onClick={() => engine.setTapeEnabled(!engineState().tapeEnabled)}
                  aria-pressed={engineState().tapeEnabled}
                  role="switch"
                  aria-label={translateAudio('tapeEmulation', 'Tape Emulation')}
                >
                  <span class="audio-settings-toggle-knob" />
                </button>
              </div>

              <Show when={tapeOn()}>
                <div class="audio-settings-cassette-grid">
                  <For each={CASSETTE_OPTIONS}>
                    {(opt) => (
                      <button
                        type="button"
                        class={`audio-settings-cassette-type${engineState().cassetteType === opt.value ? ' is-selected' : ''}`}
                        onClick={() => engine.setCassetteType(opt.value)}
                        aria-pressed={engineState().cassetteType === opt.value}
                      >
                        <span class="audio-settings-cassette-type-label">{opt.label}</span>
                        <span class="audio-settings-cassette-type-desc">{opt.desc}</span>
                      </button>
                    )}
                  </For>
                </div>

                <div class="audio-settings-cassette-sliders">
                  <div class="audio-settings-effect-slider-wrap">
                    <span class="audio-settings-effect-slider-label">{translateAudio('saturation', 'Saturation')}</span>
                    <input
                      type="range"
                      class="audio-settings-effect-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={engineState().tapeSaturation}
                      onInput={(e) => engine.setTapeSaturation(Number(e.currentTarget.value))}
                      aria-label={translateAudio('saturation', 'Tape saturation')}
                    />
                  </div>

                  <div class="audio-settings-effect-slider-wrap">
                    <span class="audio-settings-effect-slider-label">{translateAudio('bias', 'Bias')}</span>
                    <input
                      type="range"
                      class="audio-settings-effect-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={engineState().tapeBias}
                      onInput={(e) => engine.setTapeBias(Number(e.currentTarget.value))}
                      aria-label={translateAudio('bias', 'Tape bias')}
                    />
                  </div>

                  <div class="audio-settings-effect-slider-wrap">
                    <span class="audio-settings-effect-slider-label">{translateAudio('noise', 'Noise')}</span>
                    <input
                      type="range"
                      class="audio-settings-effect-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={engineState().tapeNoise}
                      onInput={(e) => engine.setTapeNoise(Number(e.currentTarget.value))}
                      aria-label={translateAudio('noise', 'Tape noise')}
                    />
                  </div>

                  <div class="audio-settings-effect-slider-wrap">
                    <span class="audio-settings-effect-slider-label">{translateAudio('wow', 'Wow')}</span>
                    <input
                      type="range"
                      class="audio-settings-effect-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={engineState().tapeWow}
                      onInput={(e) => engine.setTapeWow(Number(e.currentTarget.value))}
                      aria-label={translateAudio('wow', 'Tape wow (low-frequency pitch variation)')}
                    />
                  </div>

                  <div class="audio-settings-effect-slider-wrap">
                    <span class="audio-settings-effect-slider-label">{translateAudio('flutter', 'Flutter')}</span>
                    <input
                      type="range"
                      class="audio-settings-effect-slider"
                      min="0"
                      max="1"
                      step="0.05"
                      value={engineState().tapeFlutter}
                      onInput={(e) => engine.setTapeFlutter(Number(e.currentTarget.value))}
                      aria-label="Tape flutter (high-frequency pitch variation)"
                    />
                  </div>
                </div>

                <div class="audio-settings-deck">
                  <div class="audio-settings-effect-head">
                    <span class="audio-settings-effect-label">{translateAudio('deckMechanism', 'Deck Mechanism')}</span>
                  </div>

                  <div class="audio-settings-deck-grid">
                    <For each={DECK_OPTIONS}>
                      {(opt) => (
                        <button
                          type="button"
                          class={`audio-settings-deck-card${deck() === opt.value ? ' is-selected' : ''}`}
                          onClick={() => engine.setDeckMechanism(opt.value)}
                          aria-pressed={deck() === opt.value}
                        >
                          <span class="audio-settings-deck-card-label">{opt.label}</span>
                          <span class="audio-settings-deck-card-desc">{opt.desc}</span>
                        </button>
                      )}
                    </For>
                  </div>

                  <Show when={deck() === 'tanashin'}>
                    <div class="audio-settings-deck-extras">
                      <div class="audio-settings-effect-slider-wrap">
                        <span class="audio-settings-effect-slider-label">{translateAudio('wear', 'Wear')}</span>
                        <input
                          type="range"
                          class="audio-settings-effect-slider"
                          min="0"
                          max="1"
                          step="0.05"
                          value={engineState().tanashinWear}
                          onInput={(e) => engine.setTanashinWear(Number(e.currentTarget.value))}
                          aria-label={translateAudio('wear', 'Tanashin wear')}
                        />
                      </div>
                      <button type="button" class="audio-settings-deck-chew" onClick={() => engine.triggerTapeChew()}>
                        <SkipForward aria-hidden="true" />
                        {translateAudio('chewTape', 'Chew Tape')}
                      </button>
                    </div>
                  </Show>

                  <Show when={deck() === 'technics'}>
                    <div class="audio-settings-deck-extras">
                      <div class="audio-settings-effect-head">
                        <span class="audio-settings-effect-label">{translateAudio('dolbyC', 'Dolby C')}</span>
                        <button
                          type="button"
                          class={`audio-settings-toggle${engineState().dolbyC ? ' is-on' : ''}`}
                          onClick={() => engine.setDolbyC(!engineState().dolbyC)}
                          aria-pressed={engineState().dolbyC}
                          role="switch"
                        >
                          <span class="audio-settings-toggle-knob" />
                        </button>
                      </div>
                    </div>
                  </Show>
                </div>
              </Show>
            </div>
          </details>
        </Show>
      </div>
    </div>
  )
}
