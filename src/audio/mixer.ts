import { FxChain, type FxState } from './fx'
import { instrument, playDrum, playNote, type Patch } from './synth'
import type { Block, Project, Track } from '../state'

export type Strip = { input: GainNode; fx: FxChain; gain: GainNode; pan: StereoPannerNode; meter: AnalyserNode; to?: AudioNode }
export const barSeconds = (p: Project) => 240 / p.bpm
export const trackLength = (t: Track) => (t.loop ? Math.max(t.length, t.out - t.in) : t.out - t.in)
export const songBars = (p: Project) => Math.max(p.bars, ...p.tracks.map(t => Math.ceil((t.start + trackLength(t)) / barSeconds(p) - 0.01)))
export const patchFor = (p: Project, id: string): Patch => ({ ...instrument(id).patch, ...p.patches[id] })
/** Euclidean rhythm: spread `hits` evenly over 16 steps */
export const euclid = (hits: number, rotate: number, i: number) => hits > 0 && (((i + 16 - rotate) % 16) * hits) % 16 < hits

/** The mixing graph. The same class drives live playback and offline export. */
export class Mixer {
  input: GainNode
  private low: BiquadFilterNode
  private high: BiquadFilterNode
  private masterFx: FxChain
  out: GainNode
  analyser: AnalyserNode
  strips = new Map<string, Strip>()

  constructor(public ctx: BaseAudioContext) {
    this.input = ctx.createGain()
    this.masterFx = new FxChain(ctx)
    this.low = ctx.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 180
    this.high = ctx.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 4000
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -8; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.2
    this.out = ctx.createGain()
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 1024; this.analyser.smoothingTimeConstant = 0.75
    this.input.connect(this.masterFx.input)
    this.masterFx.output.connect(this.low).connect(this.high).connect(limit).connect(this.out).connect(this.analyser)
    this.analyser.connect(ctx.destination)
  }

  strip(id: string): Strip {
    let s = this.strips.get(id)
    if (!s) {
      const ctx = this.ctx
      s = { input: ctx.createGain(), fx: new FxChain(ctx), gain: ctx.createGain(), pan: ctx.createStereoPanner(), meter: ctx.createAnalyser() }
      s.meter.fftSize = 256
      s.input.connect(s.fx.input)
      s.fx.output.connect(s.gain).connect(s.pan)
      s.pan.connect(s.meter)
      this.route(s, this.input)
      this.strips.set(id, s)
    }
    return s
  }
  private route(s: Strip, to: AudioNode) {
    if (s.to === to) return
    if (s.to) s.pan.disconnect(s.to)
    s.pan.connect(to)
    s.to = to
  }
  private apply(id: string, fx: FxState, vol: number, pan: number, bpm: number, to = this.input) {
    const s = this.strip(id)
    s.fx.set(fx, bpm)
    s.gain.gain.value = vol
    s.pan.pan.value = pan
    this.route(s, to)
  }

  sync(p: Project) {
    this.out.gain.value = p.master.vol
    this.low.gain.value = p.master.low
    this.high.gain.value = p.master.high
    this.masterFx.set(p.master.fx, p.bpm)
    this.apply('live', p.live.fx, p.live.vol, 0, p.bpm)
    const solo = p.blocks.some(b => b.solo) || p.tracks.some(t => t.solo)
    for (const b of p.blocks.filter(b => b.type === 'fx')) {
      // a bypassed effect block passes audio through dry
      this.apply(b.id, b.on ? b.fx : { ...b.fx, on: {} }, b.vol, b.pan, p.bpm)
    }
    for (const b of p.blocks.filter(b => b.type !== 'fx')) {
      const target = p.blocks.some(f => f.id === b.route && f.type === 'fx') ? this.strip(b.route).input : this.input
      this.apply(b.id, b.fx, b.on && (!solo || b.solo) ? b.vol : 0, b.pan, p.bpm, target)
    }
    for (const t of p.tracks) this.apply(t.id, t.fx, !t.mute && (!solo || t.solo) ? t.vol : 0, t.pan, p.bpm)
    // free strips whose block or track was removed
    const ids = new Set(['live', 'deck0', 'deck1', ...p.blocks.map(b => b.id), ...p.tracks.map(t => t.id)])
    for (const [id, s] of this.strips) if (!ids.has(id)) {
      s.fx.dispose(); s.input.disconnect(); s.pan.disconnect(); this.strips.delete(id)
    }
  }

  step(p: Project, step: number, time: number, buffers: Map<string, AudioBuffer>) {
    const dur = 15 / p.bpm
    const t = time + (step % 2 ? p.swing * dur * 0.5 : 0)
    for (const b of p.blocks) {
      if (b.type === 'fx' || !b.on) continue
      const out = this.strip(b.id).input
      if (b.type === 'rhythm') { if (euclid(b.hits, b.rotate, step % 16)) playDrum(this.ctx, out, b.voice, t); continue }
      const notes = b.steps[step % b.steps.length]
      if (!notes?.length) continue
      if (b.type === 'drum') playDrum(this.ctx, out, b.voice, t)
      else if (b.type === 'sample') {
        const buf = b.assetId ? buffers.get(b.assetId) : undefined
        if (!buf) continue
        const slice = buf.duration / 16
        for (const n of notes) this.play(buf, out, t, n * slice, slice)
      } else {
        for (const n of notes) playNote(this.ctx, out, instrument(b.inst), patchFor(p, b.inst), n, t, 0.9).release(t + dur * 0.9)
      }
    }
  }

  private play(buffer: AudioBuffer, out: AudioNode, when: number, offset: number, length: number) {
    const s = this.ctx.createBufferSource()
    s.buffer = buffer
    s.connect(out)
    s.start(when, offset, length)
    return s
  }

  /** Schedule all audio tracks from song position `from`, sounding at context time `at` */
  clips(p: Project, from: number, at: number, buffers: Map<string, AudioBuffer>) {
    const live: AudioBufferSourceNode[] = []
    const end = songBars(p) * barSeconds(p)
    for (const t of p.tracks) {
      const buf = buffers.get(t.assetId), region = t.out - t.in, total = trackLength(t)
      if (!buf || region <= 0 || from >= t.start + total) continue
      const skip = Math.max(0, from - t.start), when = at + Math.max(0, t.start - from)
      const s = this.ctx.createBufferSource()
      s.buffer = buf
      if (t.loop) { s.loop = true; s.loopStart = t.in; s.loopEnd = t.out }
      s.connect(this.strip(t.id).input)
      s.start(when, t.in + (t.loop ? skip % region : skip))
      s.stop(at + Math.min(t.start + total, end) - from)
      live.push(s)
    }
    return live
  }
}
export const isMelodic = (b: Block) => b.type === 'bass' || b.type === 'melody' || b.type === 'synth'
