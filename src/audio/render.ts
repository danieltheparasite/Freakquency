import { Mp3Encoder } from '@breezystack/lamejs'
import { barSeconds, Mixer, songBars } from './mixer'
import type { Project } from '../state'

/** Bounce the arrangement offline. `only` renders one track or block as a stem. */
export async function renderMix(project: Project, buffers: Map<string, AudioBuffer>, only?: string) {
  const p = structuredClone(project)
  if (only) {
    for (const b of p.blocks) { b.solo = false; if (b.type !== 'fx' && b.id !== only) b.on = false }
    for (const t of p.tracks) { t.solo = false; t.mute = t.id !== only }
  }
  const rate = 44100, bars = songBars(p), length = bars * barSeconds(p)
  const ctx = new OfflineAudioContext(2, Math.ceil((length + 2) * rate), rate)
  await ctx.audioWorklet.addModule('/worklets.js')
  const mix = new Mixer(ctx)
  mix.sync(p)
  mix.clips(p, 0, 0, buffers)
  for (let s = 0; s < bars * 16; s++) mix.step(p, s, s * 15 / p.bpm, buffers)
  return ctx.startRendering()
}

const int16 = (d: Float32Array) => Int16Array.from(d, v => Math.max(-1, Math.min(1, v)) * 32767)

export function wav(b: AudioBuffer) {
  const ch = Math.min(2, b.numberOfChannels), bytes = b.length * ch * 2
  const view = new DataView(new ArrayBuffer(44 + bytes))
  const str = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  str(0, 'RIFF'); view.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, ch, true)
  view.setUint32(24, b.sampleRate, true); view.setUint32(28, b.sampleRate * ch * 2, true)
  view.setUint16(32, ch * 2, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, bytes, true)
  const data = Array.from({ length: ch }, (_, c) => int16(b.getChannelData(c)))
  const out = new Int16Array(view.buffer, 44)
  for (let i = 0; i < b.length; i++) for (let c = 0; c < ch; c++) out[i * ch + c] = data[c][i]
  return new Blob([view.buffer], { type: 'audio/wav' })
}

export function mp3(b: AudioBuffer) {
  const enc = new Mp3Encoder(2, b.sampleRate, 192)
  const l = int16(b.getChannelData(0)), r = int16(b.getChannelData(Math.min(1, b.numberOfChannels - 1)))
  const parts: BlobPart[] = []
  for (let i = 0; i < l.length; i += 1152) parts.push(new Uint8Array(enc.encodeBuffer(l.subarray(i, i + 1152), r.subarray(i, i + 1152))))
  parts.push(new Uint8Array(enc.flush()))
  return new Blob(parts, { type: 'audio/mpeg' })
}

/** Tempo and first beat from onset autocorrelation (an estimate) */
export function detectBeat(b: AudioBuffer) {
  const d = b.getChannelData(0), hop = 512, fps = b.sampleRate / hop
  const n = Math.min(Math.floor(d.length / hop), Math.floor(fps * 90))
  const onset = new Float32Array(n)
  let prev = 0
  for (let i = 0; i < n; i++) {
    let e = 0
    for (let j = i * hop; j < (i + 1) * hop; j++) e += d[j] * d[j]
    e = Math.sqrt(e / hop)
    onset[i] = Math.max(0, e - prev)
    prev = e
  }
  if (n < fps * 3) return { bpm: 0, beat: 0 }
  const at = (x: number) => { const i = Math.floor(x); return i + 1 < n ? onset[i] + (onset[i + 1] - onset[i]) * (x - i) : 0 }
  let best = 0, bpm = 0
  for (let t = 70; t <= 180; t += 0.5) {
    const lag = fps * 60 / t
    let s = 0
    for (let i = 0; i < n - lag * 2; i++) s += onset[i] * (at(i + lag) + 0.5 * at(i + lag * 2))
    s *= 1 - Math.abs(Math.log2(t / 120)) * 0.15
    if (s > best) { best = s; bpm = t }
  }
  if (!bpm) return { bpm: 0, beat: 0 }
  const lag = fps * 60 / bpm
  let phase = 0, top = 0
  for (let o = 0; o < lag; o++) {
    let s = 0
    for (let x = o; x < n; x += lag) s += at(x)
    if (s > top) { top = s; phase = o }
  }
  return { bpm, beat: phase / fps }
}

export function peaks(b: AudioBuffer, n: number) {
  const d = b.getChannelData(0), size = d.length / n
  return Array.from({ length: n }, (_, i) => {
    let m = 0
    for (let j = Math.floor(i * size); j < (i + 1) * size; j += Math.max(1, Math.floor(size / 60))) m = Math.max(m, Math.abs(d[j]))
    return m
  })
}
