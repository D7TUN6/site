#!/usr/bin/env bun
// Renders the d7tun6 station idents with the Commodore 64 SAM speech
// synthesizer (sam-js), then runs them through a lo-fi broadcast chain.
// Also builds the top-of-hour collage and the ambient night beds.
//
// Usage:
//   node generate-jingle.mjs jingle  '{"out":"...","text":"...","variant":"cassette",...}'
//   node generate-jingle.mjs collage '{"out":"...","files":["a.wav","b.wav"]}'
//   node generate-jingle.mjs bed     '{"out":"...","duration":120,"seed":1}'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import SamJs from './samjs.esm.min.js'

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const [mode, raw] = process.argv.slice(2)
if (!mode || !raw) {
  console.error('usage: generate-jingle.mjs <jingle|collage|bed> <json>')
  process.exit(2)
}
const options = JSON.parse(raw)

const VARIANT_FILTERS = {
  clean: 'highpass=f=110,lowpass=f=7200',
  cassette: 'highpass=f=180,lowpass=f=5200,aecho=0.8:0.7:22:0.22',
  radio: 'highpass=f=260,lowpass=f=4200,acompressor=threshold=-19dB:ratio=4:attack=4:release=70',
  vocoder: 'highpass=f=300,lowpass=f=3600,aecho=0.8:0.6:9:0.35,acompressor=threshold=-17dB:ratio=5:attack=3:release=60',
}

function ffmpeg(args) {
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: ['ignore', 'ignore', 'inherit'],
  })
}

function normalizeSpeechText(value) {
  return String(value || '').replace(/(^|[^a-z0-9])fm(?![a-z0-9])/gi, (_match, prefix) => `${prefix}F M`)
}

// SAM otherwise voices "FM" as one word. Store/display "F M" and feed the
// synthesizer "F, M" so the two letters get a real audible pause between them.
function samInputText(value) {
  return normalizeSpeechText(value).replace(/\bF M\b/g, 'F, M')
}

function renderJingle(opts) {
  const text = normalizeSpeechText(opts.text).trim()
  if (!text) throw new Error('jingle text is empty')
  const variant = VARIANT_FILTERS[opts.variant] ? opts.variant : 'cassette'
  const sam = new SamJs({
    speed: clamp(opts.speed, 40, 110, 72),
    pitch: clamp(opts.pitch, 20, 100, 64),
    throat: clamp(opts.throat, 80, 180, 128),
    mouth: clamp(opts.mouth, 80, 180, 128),
  })
  const wav = Buffer.from(sam.wav(samInputText(text)))
  const dir = mkdtempSync(path.join(tmpdir(), 'd7tun6-sam-'))
  const rawWav = path.join(dir, 'raw.wav')
  try {
    writeFileSync(rawWav, wav)
    const chain = [
      VARIANT_FILTERS[variant],
      'acompressor=threshold=-20dB:ratio=3:attack=5:release=90',
      'alimiter=limit=0.92',
      'volume=1.15',
      'aresample=44100',
      'aformat=sample_fmts=s16:channel_layouts=stereo',
      'afade=t=in:st=0:d=0.03',
      'areverse',
      'afade=t=in:st=0:d=0.09',
      'areverse',
    ].join(',')
    ffmpeg(['-i', rawWav, '-af', chain, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', opts.out])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function renderCollage(opts) {
  const files = (opts.files || []).filter(Boolean).slice(0, 4)
  if (files.length === 0) throw new Error('collage needs at least one jingle')
  const inputs = files.flatMap((f) => ['-i', f])
  const concatIn = files.map((_, i) => `[${i}:a]`).join('')
  const filter = [
    `${concatIn}concat=n=${files.length}:v=0:a=1`,
    'atrim=0:15',
    'acompressor=threshold=-18dB:ratio=3:attack=5:release=90',
    'alimiter=limit=0.94',
    'aresample=44100',
    'aformat=sample_fmts=s16:channel_layouts=stereo',
    'afade=t=in:st=0:d=0.25',
    'afade=t=out:st=13.8:d=1.2',
  ].join(',')
  ffmpeg([...inputs, '-filter_complex', filter, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', opts.out])
}

function renderBed(opts) {
  const duration = clamp(opts.duration, 30, 600, 120)
  const seed = clamp(opts.seed, 1, 9999, 1)
  const inputs = [
    ['-f', 'lavfi', '-i', `sine=frequency=55:sample_rate=44100:duration=${duration}`],
    ['-f', 'lavfi', '-i', `sine=frequency=82.407:sample_rate=44100:duration=${duration}`],
    ['-f', 'lavfi', '-i', `sine=frequency=110:sample_rate=44100:duration=${duration}`],
    ['-f', 'lavfi', '-i', `anoisesrc=color=pink:duration=${duration}:amplitude=0.06:seed=${seed}`],
  ].flat()
  const filter = [
    '[0:a]volume=0.20,tremolo=f=0.12:d=0.30[a0]',
    '[1:a]volume=0.11,tremolo=f=0.17:d=0.36[a1]',
    '[2:a]volume=0.06[a2]',
    '[3:a]lowpass=f=900,volume=0.09[a3]',
    '[a0][a1][a2][a3]amix=inputs=4:duration=longest:normalize=0',
    'lowpass=f=1500',
    'aecho=0.8:0.6:600:0.25',
    `afade=t=in:st=0:d=5`,
    `afade=t=out:st=${Math.max(0, duration - 5)}:d=5`,
    'aresample=44100',
    'aformat=channel_layouts=stereo',
  ].join(',')
  ffmpeg([...inputs, '-filter_complex', filter, '-t', String(duration), '-ar', '44100', '-ac', '2', '-c:a', 'libvorbis', '-q:a', '4', opts.out])
}

function clamp(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.round(n)))
}

if (mode === 'jingle') renderJingle(options)
else if (mode === 'collage') renderCollage(options)
else if (mode === 'bed') renderBed(options)
else throw new Error(`unknown mode ${mode}`)

// Liquidsoap runs as a different (dynamic) user; make the generated file
// readable by it without widening the whole site umask.
chmodSync(options.out, 0o644)
