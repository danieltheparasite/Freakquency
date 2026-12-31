export const FX = ['pitch', 'distortion', 'crush', 'highpass', 'lowpass', 'chorus', 'flanger', 'delay', 'reverb'] as const
export type FxName = (typeof FX)[number]
export type FxState = { order: FxName[]; on: Partial<Record<FxName, boolean>>; amt: Partial<Record<FxName, number>> }
export const noFx = (): FxState => ({ order: [...FX], on: {}, amt: {} })
export const fxAmount = (s: FxState, n: FxName) => s.amt[n] ?? (n === 'pitch' ? 0.5 : 0.4)

const impulses = new WeakMap<BaseAudioContext, AudioBuffer>()
function impulse(ctx: BaseAudioContext) {
  let b = impulses.get(ctx)
  if (!b) {
    const len = Math.floor(ctx.sampleRate * 2.4)
    b = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3
    }
    impulses.set(ctx, b)
  }
  return b
}

type Unit = { in: AudioNode; out: AudioNode; set(a: number, bpm: number): void; stop?(): void }

function unit(ctx: BaseAudioContext, name: FxName): Unit {
  const input = ctx.createGain(), out = ctx.createGain()
  const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g }
  if (name === 'lowpass' || name === 'highpass') {
    const f = ctx.createBiquadFilter(); f.type = name; f.Q.value = 3
    input.connect(f).connect(out)
    return { in: input, out, set: a => { f.frequency.value = name === 'lowpass' ? 150 + 17000 * (1 - a) ** 3 : 20 + 6000 * a ** 2 } }
  }
  if (name === 'distortion') {
    const s = ctx.createWaveShaper(); s.oversample = '2x'
    input.connect(s).connect(out)
    return { in: input, out, set: a => {
      const k = 1 + a * 60, c = new Float32Array(1024)
      for (let i = 0; i < 1024; i++) c[i] = Math.tanh(k * (i / 511.5 - 1)) / Math.tanh(k)
      s.curve = c; out.gain.value = 1 - a * 0.5
    } }
  }
  if (name === 'crush' || name === 'pitch') {
    const w = new AudioWorkletNode(ctx, name === 'crush' ? 'crusher' : 'pitch', { outputChannelCount: [2] })
    input.connect(w).connect(out)
    return { in: input, out, set: a => {
      if (name === 'crush') w.parameters.get('amount')!.value = a
      else w.parameters.get('semitones')!.value = Math.round(a * 24 - 12)
    } }
  }
  const dry = gain(), wet = gain(0)
  input.connect(dry).connect(out)
  wet.connect(out)
  if (name === 'reverb') {
    const c = ctx.createConvolver(); c.buffer = impulse(ctx)
    input.connect(c).connect(wet)
    return { in: input, out, set: a => { wet.gain.value = a * 1.3; dry.gain.value = 1 - a * 0.5 } }
  }
  const d = ctx.createDelay(2), fb = gain(0)
  input.connect(d).connect(wet)
  d.connect(fb).connect(d)
  if (name === 'delay') {
    return { in: input, out, set: (a, bpm) => { d.delayTime.value = 45 / bpm; fb.gain.value = 0.2 + a * 0.5; wet.gain.value = a } }
  }
  const flange = name === 'flanger'
  const lfo = ctx.createOscillator(), depth = gain(flange ? 0.002 : 0.004)
  d.delayTime.value = flange ? 0.003 : 0.022
  lfo.frequency.value = flange ? 0.25 : 1.4
  lfo.connect(depth).connect(d.delayTime)
  lfo.start()
  return { in: input, out, stop: () => lfo.stop(), set: a => { wet.gain.value = a; fb.gain.value = flange ? a * 0.75 : 0 } }
}

/** A re-patchable insert rack. Works in live and offline contexts. */
export class FxChain {
  input: GainNode
  output: GainNode
  private units: [FxName, Unit][] = []
  private sig = ''
  constructor(private ctx: BaseAudioContext) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.input.connect(this.output)
  }
  set(state: FxState, bpm: number) {
    const active = state.order.filter(n => state.on[n])
    const sig = active.join()
    if (sig !== this.sig) {
      this.dispose()
      this.input.disconnect()
      this.units = active.map(n => [n, unit(this.ctx, n)])
      let last: AudioNode = this.input
      for (const [, u] of this.units) { last.connect(u.in); last = u.out }
      last.connect(this.output)
      this.sig = sig
    }
    for (const [n, u] of this.units) u.set(fxAmount(state, n), bpm)
  }
  dispose() {
    for (const [, u] of this.units) { u.stop?.(); u.out.disconnect() }
    this.units = []
  }
}
