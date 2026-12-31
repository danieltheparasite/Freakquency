export type Patch = {
  wave: OscillatorType; voices: number; detune: number
  a: number; d: number; s: number; r: number
  cutoff: number; res: number; env: number
  vib: number; vibRate: number; level: number
}
type Kind = 'sub' | 'organ' | 'fm' | 'pluck' | 'drum' | 'weird'
export type Instrument = { id: string; name: string; group: string; kind: Kind; patch: Patch; ratio?: number; index?: number; partials?: number[]; drum?: DrumName }

const base: Patch = { wave: 'sawtooth', voices: 1, detune: 0, a: 0.005, d: 0.3, s: 0.5, r: 0.2, cutoff: 8000, res: 0.7, env: 0, vib: 0, vibRate: 5, level: 0.35 }
const mk = (id: string, name: string, group: string, kind: Kind, patch: Partial<Patch> = {}, extra: Partial<Instrument> = {}): Instrument =>
  ({ id, name, group, kind, patch: { ...base, ...patch }, ...extra })

export const INSTRUMENTS: Instrument[] = [
  mk('grand', 'Grand piano', 'Keys', 'organ', { d: 1.8, s: 0, r: 0.35, cutoff: 3200, env: 2, level: 0.55 }, { partials: [1, 0.55, 0.3, 0.18, 0.1, 0.07, 0.04, 0.03] }),
  mk('epiano', 'Electric piano', 'Keys', 'fm', { d: 1.4, s: 0.15, r: 0.3 }, { ratio: 1, index: 1.6 }),
  mk('synpiano', 'Synth piano', 'Keys', 'sub', { wave: 'square', voices: 2, detune: 7, d: 0.8, s: 0.1, cutoff: 1800, env: 2.5, level: 0.25 }),
  mk('organ', 'Organ', 'Keys', 'organ', { a: 0.01, s: 1, r: 0.08, vib: 4, vibRate: 6, level: 0.25 }, { partials: [1, 0.8, 0.6, 0.5, 0, 0.3, 0, 0.25] }),
  mk('harpsi', 'Harpsichord', 'Keys', 'pluck', { r: 0.15, cutoff: 9000, level: 0.5 }),
  mk('analog', 'Analog synth', 'Synths', 'sub', { voices: 3, detune: 14, a: 0.01, cutoff: 1500, res: 4, env: 2, level: 0.22 }),
  mk('lead', 'Lead', 'Synths', 'sub', { wave: 'square', voices: 2, detune: 9, s: 0.8, cutoff: 4000, vib: 12, level: 0.2 }),
  mk('bass', 'Bass', 'Synths', 'sub', { d: 0.25, s: 0.6, r: 0.08, cutoff: 400, res: 6, env: 2.5, level: 0.5 }),
  mk('pad', 'Ambient pad', 'Synths', 'sub', { voices: 4, detune: 18, a: 0.7, d: 1, s: 0.8, r: 1.6, cutoff: 1400, level: 0.14 }),
  mk('pluck', 'Pluck', 'Synths', 'sub', { wave: 'triangle', voices: 2, detune: 8, d: 0.25, s: 0, cutoff: 900, env: 3, level: 0.5 }),
  mk('guitar', 'Guitar', 'Other', 'pluck', { r: 0.25, cutoff: 3500, level: 0.6 }),
  mk('bells', 'Bells', 'Other', 'fm', { d: 2.5, s: 0, r: 1.5 }, { ratio: 3.5, index: 3 }),
  mk('strings', 'Strings', 'Other', 'sub', { voices: 4, detune: 12, a: 0.25, s: 0.9, r: 0.6, cutoff: 3200, vib: 8, level: 0.14 }),
  mk('flute', 'Flute', 'Other', 'organ', { a: 0.08, s: 0.9, r: 0.15, vib: 14, level: 0.35 }, { partials: [1, 0.18, 0.05] }),
  mk('zap', 'Zap', 'Other', 'weird', { wave: 'sawtooth', d: 0.35, s: 0, cutoff: 5000, res: 12, env: -3 }),
  mk('alien', 'Alien radio', 'Other', 'fm', { a: 0.05, s: 0.7, vib: 90, vibRate: 11, level: 0.22 }, { ratio: 1.414, index: 6 }),
  mk('kit', 'Drum kit', 'Drums', 'drum'),
  mk('kick', 'Kick', 'Drums', 'drum', {}, { drum: 'kick' }),
  mk('snare', 'Snare', 'Drums', 'drum', {}, { drum: 'snare' }),
  mk('hat', 'Hi-hat', 'Drums', 'drum', {}, { drum: 'hat' }),
  mk('clap', 'Clap', 'Drums', 'drum', {}, { drum: 'clap' }),
  mk('tom', 'Tom', 'Drums', 'drum', {}, { drum: 'tom' }),
]
export const instrument = (id: string) => INSTRUMENTS.find(i => i.id === id) ?? INSTRUMENTS[0]

export const DRUMS = ['kick', 'snare', 'hat', 'open', 'clap', 'tom', 'rim', 'cowbell'] as const
export type DrumName = (typeof DRUMS)[number]
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
export const noteName = (m: number) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][m % 12] + (Math.floor(m / 12) - 1)

const noises = new WeakMap<BaseAudioContext, AudioBuffer>()
function noise(ctx: BaseAudioContext) {
  let b = noises.get(ctx)
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noises.set(ctx, b)
  }
  return b
}

export function playDrum(ctx: BaseAudioContext, out: AudioNode, name: DrumName, t: number, vel = 1) {
  const env = (level: number, dur: number, at = t) => {
    const g = ctx.createGain()
    g.gain.setValueAtTime(level * vel, at)
    g.gain.exponentialRampToValueAtTime(0.001, at + dur)
    g.connect(out)
    return g
  }
  const tone = (type: OscillatorType, from: number, to: number, dur: number, level: number) => {
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.setValueAtTime(from, t)
    o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.6)
    o.connect(env(level, dur))
    o.start(t); o.stop(t + dur)
  }
  const hiss = (type: BiquadFilterType, f: number, dur: number, level: number, at = t) => {
    const s = ctx.createBufferSource(), flt = ctx.createBiquadFilter()
    s.buffer = noise(ctx); flt.type = type; flt.frequency.value = f
    s.connect(flt).connect(env(level, dur, at))
    s.start(at, Math.random() * 0.4); s.stop(at + dur)
  }
  if (name === 'kick') tone('sine', 160, 42, 0.45, 1)
  if (name === 'snare') { tone('triangle', 220, 140, 0.14, 0.5); hiss('highpass', 1500, 0.2, 0.6) }
  if (name === 'hat') hiss('highpass', 7500, 0.05, 0.4)
  if (name === 'open') hiss('highpass', 7000, 0.35, 0.3)
  if (name === 'clap') [0, 0.012, 0.024].forEach((d, i) => hiss('bandpass', 1300, i === 2 ? 0.18 : 0.02, 0.9, t + d))
  if (name === 'tom') tone('sine', 190, 90, 0.35, 0.8)
  if (name === 'rim') tone('square', 800, 700, 0.04, 0.25)
  if (name === 'cowbell') { tone('square', 560, 558, 0.25, 0.14); tone('square', 835, 832, 0.25, 0.14) }
}

// Karplus-Strong plucked string, cached per context and note
const strings = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>()
function stringBuffer(ctx: BaseAudioContext, midi: number) {
  let m = strings.get(ctx)
  if (!m) strings.set(ctx, (m = new Map()))
  let b = m.get(midi)
  if (!b) {
    const period = Math.max(2, Math.round(ctx.sampleRate / hz(midi)))
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = i < period ? Math.random() * 2 - 1 : 0.498 * (d[i - period] + d[i - period + 1])
    m.set(midi, b)
  }
  return b
}

const KIT: DrumName[] = ['kick', 'rim', 'snare', 'clap', 'snare', 'tom', 'hat', 'tom', 'hat', 'tom', 'open', 'cowbell']
export type Voice = { release(t: number): void }

export function playNote(ctx: BaseAudioContext, out: AudioNode, inst: Instrument, p: Patch, midi: number, t: number, vel = 1): Voice {
  if (inst.kind === 'drum') {
    playDrum(ctx, out, inst.drum ?? KIT[midi % 12], t, vel)
    return { release() {} }
  }
  const amp = ctx.createGain(), filter = ctx.createBiquadFilter()
  const sources: AudioScheduledSourceNode[] = []
  const freq = hz(midi), peak = p.level * vel
  filter.type = 'lowpass'; filter.Q.value = p.res
  const top = Math.min(18000, Math.max(80, p.cutoff * 2 ** p.env))
  filter.frequency.setValueAtTime(top, t)
  filter.frequency.setTargetAtTime(p.cutoff, t, Math.max(0.01, p.d / 3))
  filter.connect(amp).connect(out)
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(peak, t + p.a)
  if (inst.kind !== 'pluck') amp.gain.setTargetAtTime(peak * p.s, t + p.a, Math.max(0.01, p.d / 3))

  let vib: GainNode | undefined
  if (p.vib) {
    const lfo = ctx.createOscillator()
    vib = ctx.createGain(); vib.gain.value = p.vib
    lfo.frequency.value = p.vibRate
    lfo.connect(vib); sources.push(lfo)
  }
  const osc = (f: number, cents = 0) => {
    const o = ctx.createOscillator()
    o.frequency.value = f; o.detune.value = cents
    vib?.connect(o.detune)
    sources.push(o)
    return o
  }
  if (inst.kind === 'pluck') {
    const s = ctx.createBufferSource()
    s.buffer = stringBuffer(ctx, midi)
    s.connect(filter); sources.push(s)
  } else if (inst.kind === 'fm') {
    const car = osc(freq), mod = osc(freq * inst.ratio!), depth = ctx.createGain()
    depth.gain.setValueAtTime(freq * inst.index!, t)
    depth.gain.setTargetAtTime(freq * inst.index! * 0.15, t, p.d / 2)
    mod.connect(depth).connect(car.frequency)
    car.connect(filter)
  } else if (inst.kind === 'organ') {
    const o = osc(freq), real = new Float32Array([0, ...inst.partials!])
    o.setPeriodicWave(ctx.createPeriodicWave(real, new Float32Array(real.length)))
    o.connect(filter)
  } else {
    for (let i = 0; i < p.voices; i++) {
      const o = osc(freq, p.voices > 1 ? (i / (p.voices - 1) - 0.5) * p.detune * 2 : 0)
      o.type = p.wave
      if (inst.kind === 'weird') { o.frequency.setValueAtTime(freq * 6, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.12) }
      o.connect(filter)
    }
  }
  sources.forEach(s => s.start(t))
  sources[sources.length - 1].onended = () => amp.disconnect()
  return {
    release(at) {
      at = Math.max(at, t + p.a + 0.001) // let slow attacks finish
      amp.gain.cancelScheduledValues(at)
      amp.gain.setTargetAtTime(0, at, Math.max(0.01, p.r / 4))
      sources.forEach(s => { try { s.stop(at + p.r * 1.5 + 0.05) } catch { /* stopped */ } })
    },
  }
}
