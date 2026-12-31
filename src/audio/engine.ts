import { store, idb, uid, type Asset, type Project } from '../state'
import { barSeconds, Mixer, patchFor, songBars, trackLength, isMelodic, type Strip } from './mixer'
import { instrument, playDrum, playNote, type DrumName, type Voice } from './synth'
import { detectBeat, wav } from './render'

export const buffers = new Map<string, AudioBuffer>()
type Listener = () => void
const listeners = new Set<Listener>()
export const onEngine = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f) } }
const notify = () => listeners.forEach(f => f())

export class Deck {
  buffer?: AudioBuffer
  playing = false
  loop?: { a: number; b: number }
  private offset = 0
  private started = 0
  private rate = 1
  private src?: AudioBufferSourceNode
  private low: BiquadFilterNode
  private mid: BiquadFilterNode
  private high: BiquadFilterNode
  private lp: BiquadFilterNode
  private hp: BiquadFilterNode
  private cross: GainNode
  strip: Strip

  constructor(private mixer: Mixer, public index: 0 | 1) {
    const ctx = mixer.ctx
    const f = (type: BiquadFilterType, freq: number) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = freq; return n }
    this.low = f('lowshelf', 220); this.mid = f('peaking', 1000); this.high = f('highshelf', 3500)
    this.lp = f('lowpass', 20000); this.hp = f('highpass', 10)
    this.strip = mixer.strip('deck' + index)
    this.cross = ctx.createGain()
    this.low.connect(this.mid).connect(this.high).connect(this.lp).connect(this.hp).connect(this.strip.input)
    this.strip.pan.disconnect()
    this.strip.pan.connect(this.strip.meter)
    this.strip.pan.connect(this.cross).connect(mixer.input)
    this.strip.to = this.cross
  }
  get duration() { return this.buffer?.duration ?? 0 }
  position() {
    if (!this.playing) return this.offset
    let t = this.offset + (this.mixer.ctx.currentTime - this.started) * this.rate
    const l = this.loop
    if (l && t > l.b) t = l.a + ((t - l.a) % (l.b - l.a))
    return Math.min(t, this.duration)
  }
  private kill() { if (this.src) { this.src.onended = null; try { this.src.stop() } catch { /* done */ } this.src.disconnect(); this.src = undefined } }
  private start(at: number) {
    this.kill()
    if (!this.buffer) return
    const s = this.mixer.ctx.createBufferSource()
    s.buffer = this.buffer
    s.playbackRate.value = this.rate
    if (this.loop) { s.loop = true; s.loopStart = this.loop.a; s.loopEnd = this.loop.b; if (at >= this.loop.b) at = this.loop.a }
    s.onended = () => { this.playing = false; this.offset = 0; notify() }
    s.connect(this.low)
    s.start(0, at)
    this.src = s
    this.offset = at
    this.started = this.mixer.ctx.currentTime
    this.playing = true
  }
  load(buffer?: AudioBuffer) { this.kill(); this.buffer = buffer; this.playing = false; this.offset = 0; this.loop = undefined; notify() }
  play() { this.start(this.offset); notify() }
  pause() { this.offset = this.position(); this.playing = false; this.kill(); notify() }
  stop() { this.kill(); this.playing = false; this.offset = 0; notify() }
  seek(t: number) {
    t = Math.max(0, Math.min(t, this.duration - 0.05))
    if (this.loop && (t < this.loop.a || t > this.loop.b)) this.loop = undefined
    if (this.playing) this.start(t); else this.offset = t
    notify()
  }
  setLoop(a?: number, b?: number) {
    const at = this.position()
    this.loop = a !== undefined && b !== undefined && b - a > 0.02 ? { a, b: Math.min(b, this.duration) } : undefined
    if (this.playing) this.start(at); else this.offset = at
    notify()
  }
  sync(p: Project) {
    const d = p.decks[this.index]
    if (d.rate !== this.rate) {
      const at = this.position()
      this.rate = d.rate
      this.offset = at
      this.started = this.mixer.ctx.currentTime
      if (this.src) this.src.playbackRate.value = d.rate
    }
    this.low.gain.value = d.low; this.mid.gain.value = d.mid; this.high.gain.value = d.high
    this.lp.frequency.value = d.filter < 0 ? 120 * (20000 / 120) ** (1 + d.filter) : 20000
    this.hp.frequency.value = d.filter > 0 ? 10 * 600 ** d.filter : 10
    this.strip.fx.set({ ...d.fx, on: { ...d.fx.on, pitch: d.tone !== 0 }, amt: { ...d.fx.amt, pitch: (d.tone + 12) / 24 } }, p.bpm)
    this.strip.gain.gain.value = d.vol * d.trim
    this.cross.gain.value = Math.cos((this.index ? 1 - p.cross : p.cross) * Math.PI / 2)
  }
}

class Engine {
  ctx!: AudioContext
  mixer!: Mixer
  decks!: Deck[]
  private tap!: AudioWorkletNode
  private chunks: Float32Array[][] = []
  private mic?: MediaStream
  private micSource?: MediaStreamAudioSourceNode
  recording: '' | 'master' | 'mic' = ''
  private recordStart = 0
  playing = false
  private timer = 0
  private next = 0
  private stepNo = 0
  private marks: { time: number; step: number }[] = []
  private clipNodes: AudioBufferSourceNode[] = []
  private clipSig = ''
  private paused = 0
  recordTo = ''
  private voices = new Map<number, Voice>()
  private sustained: Voice[] = []
  sustain = false
  held = new Set<number>()
  private down = new Set<number>() // keys still pressed, even while audio is starting
  private booting?: Promise<void>

  /** Must first run from a user gesture */
  boot() {
    return this.booting ??= (async () => {
      this.ctx = new AudioContext({ latencyHint: 'interactive' })
      void this.ctx.resume()
      await this.ctx.audioWorklet.addModule('/worklets.js')
      this.mixer = new Mixer(this.ctx)
      this.decks = [new Deck(this.mixer, 0), new Deck(this.mixer, 1)]
      this.tap = new AudioWorkletNode(this.ctx, 'recorder')
      const mute = this.ctx.createGain(); mute.gain.value = 0
      this.tap.connect(mute).connect(this.ctx.destination)
      this.tap.port.onmessage = e => { if (this.recording) this.chunks.push(e.data) }
      this.sync()
      store.subscribe(() => this.sync())
      await this.restore()
    })()
  }
  get ready() { return !!this.decks }

  private sync() {
    const p = store.get()
    this.mixer.sync(p)
    this.decks.forEach(d => d.sync(p))
    const sig = JSON.stringify([p.bpm, p.bars, p.tracks.map(t => [t.id, t.assetId, t.start, t.in, t.out, t.loop, t.length])])
    if (this.playing && sig !== this.clipSig) this.scheduleClips(this.position(), this.ctx.currentTime)
    this.clipSig = sig
  }

  async buffer(id: string) {
    let b = buffers.get(id)
    if (!b) {
      const a = await idb.get<Asset>('assets', id)
      if (!a) return
      b = await this.ctx.decodeAudioData(await a.blob.arrayBuffer())
      buffers.set(id, b)
    }
    return b
  }
  /** Reload decoded audio after opening a project or undo */
  async restore() {
    const p = store.get()
    const ids = [...p.tracks.map(t => t.assetId), ...p.blocks.map(b => b.assetId), ...p.decks.map(d => d.assetId)]
    await Promise.all(ids.map(id => id && this.buffer(id)))
    this.decks.forEach((d, i) => {
      const id = p.decks[i].assetId, b = id ? buffers.get(id) : undefined
      if (d.buffer !== b) d.load(b)
    })
    if (this.playing) this.scheduleClips(this.position(), this.ctx.currentTime)
    notify()
  }

  async importFile(file: Blob, name: string): Promise<Asset> {
    await this.boot()
    const buf = await this.ctx.decodeAudioData(await file.arrayBuffer())
    const asset: Asset = { id: uid(), name: name.replace(/\.[^.]+$/, ''), created: Date.now(), kind: 'audio', blob: file, duration: buf.duration, ...detectBeat(buf) }
    await idb.put('assets', asset)
    buffers.set(asset.id, buf)
    return asset
  }

  // ---- transport ----
  private scheduleClips(from: number, at: number) {
    this.clipNodes.forEach(s => { try { s.stop() } catch { /* done */ } })
    this.clipNodes = this.mixer.clips(store.get(), from, at, buffers)
  }
  position() {
    if (!this.playing) return this.paused
    const now = this.ctx.currentTime
    while (this.marks.length > 1 && this.marks[1].time <= now) this.marks.shift()
    const m = this.marks[0]
    return m ? Math.max(0, m.step * 15 / store.get().bpm + (now - m.time)) : this.paused
  }
  async toggle() {
    await this.boot()
    if (this.playing) { this.paused = this.position(); this.halt(); return }
    await this.ctx.resume()
    const p = store.get(), dur = 15 / p.bpm
    this.stepNo = Math.round(this.paused / dur) % (songBars(p) * 16)
    this.next = this.ctx.currentTime + 0.06
    this.marks = []
    this.playing = true
    this.scheduleClips(this.stepNo * dur, this.next)
    const tick = () => {
      const q = store.get()
      while (this.next < this.ctx.currentTime + 0.12) {
        if (this.stepNo >= songBars(q) * 16) { this.stepNo = 0; this.clipNodes = this.mixer.clips(q, 0, this.next, buffers) }
        this.mixer.step(q, this.stepNo, this.next, buffers)
        this.marks.push({ time: this.next, step: this.stepNo })
        this.next += 15 / q.bpm
        this.stepNo++
      }
    }
    tick()
    this.timer = window.setInterval(tick, 25)
    notify()
  }
  private halt() {
    clearInterval(this.timer)
    this.playing = false
    this.clipNodes.forEach(s => { try { s.stop() } catch { /* done */ } })
    this.clipNodes = []
    notify()
  }
  rewind() { if (this.playing) this.halt(); this.paused = 0; notify() }

  // ---- live playing ----
  private quantise(write: (step: number) => void) {
    if (this.playing) write(Math.round(this.position() * store.get().bpm / 15))
  }
  async noteOn(midi: number) {
    this.down.add(midi)
    await this.boot()
    if (!this.down.has(midi)) return
    this.voices.get(midi)?.release(this.ctx.currentTime)
    const p = store.get()
    this.voices.set(midi, playNote(this.ctx, this.mixer.strip('live').input, instrument(p.inst), patchFor(p, p.inst), midi, this.ctx.currentTime))
    this.held.add(midi)
    const target = p.blocks.find(b => b.id === this.recordTo)
    if (target && isMelodic(target)) this.quantise(s => store.set(q => {
      const b = q.blocks.find(x => x.id === target.id)!, i = s % b.steps.length
      if (instrument(q.inst).kind !== 'drum') b.inst = q.inst
      if (!b.steps[i].includes(midi)) b.steps[i].push(midi)
    }, 'take'))
    notify()
  }
  async audition(midi: number, inst: string) {
    await this.boot()
    const now = this.ctx.currentTime
    playNote(this.ctx, this.mixer.strip('live').input, instrument(inst), patchFor(store.get(), inst), midi, now).release(now + 0.2)
  }
  noteOff(midi: number) {
    this.down.delete(midi)
    const v = this.voices.get(midi)
    if (v) { if (this.sustain) this.sustained.push(v); else v.release(this.ctx.currentTime) }
    this.voices.delete(midi)
    this.held.delete(midi)
    notify()
  }
  setSustain(on: boolean) {
    this.sustain = on
    if (!on && this.ready) { this.sustained.forEach(v => v.release(this.ctx.currentTime)); this.sustained = [] }
    notify()
  }
  panic() {
    this.down.clear()
    if (!this.ready) return
    this.setSustain(false)
    this.voices.forEach(v => v.release(this.ctx.currentTime))
    this.voices.clear()
    this.held.clear()
    notify()
  }
  async hit(name: DrumName) {
    await this.boot()
    playDrum(this.ctx, this.mixer.strip('live').input, name, this.ctx.currentTime)
    const target = store.get().blocks.find(b => b.id === this.recordTo)
    if (target?.type === 'drum') this.quantise(s => store.set(q => {
      const b = q.blocks.find(x => x.type === 'drum' && x.voice === name) ?? q.blocks.find(x => x.id === target.id)!
      b.steps[s % b.steps.length] = [1]
    }, 'take'))
  }

  // ---- recording (lossless PCM) ----
  async record(kind: 'master' | 'mic') {
    await this.boot()
    await this.ctx.resume()
    if (kind === 'mic') {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } })
      this.micSource = this.ctx.createMediaStreamSource(this.mic)
      this.micSource.connect(this.tap)
    } else this.mixer.analyser.connect(this.tap)
    this.chunks = []
    this.recordStart = this.playing ? this.position() : 0
    this.recording = kind
    notify()
  }
  async stopRecord() {
    const kind = this.recording
    if (!kind) return
    this.recording = ''
    if (kind === 'mic') { this.micSource?.disconnect(); this.mic?.getTracks().forEach(t => t.stop()) }
    else this.mixer.analyser.disconnect(this.tap)
    const length = this.chunks.reduce((n, c) => n + c[0].length, 0)
    notify()
    if (!length) return
    const buf = this.ctx.createBuffer(2, length, this.ctx.sampleRate)
    let at = 0
    for (const [l, r] of this.chunks) { buf.copyToChannel(l as Float32Array<ArrayBuffer>, 0, at); buf.copyToChannel(r as Float32Array<ArrayBuffer>, 1, at); at += l.length }
    this.chunks = []
    const n = (await idb.all<Asset>('assets')).filter(a => a.name.startsWith(kind === 'mic' ? 'Voice' : 'Take')).length + 1
    const asset = await this.importFile(wav(buf), `${kind === 'mic' ? 'Voice' : 'Take'} ${n}`)
    // a master take already contains the mix, so it lands muted to avoid doubling
    this.addTrack(asset, this.recordStart, kind === 'master')
    return asset
  }
  addTrack(a: Asset, start = 0, mute = false) {
    store.set(p => { p.tracks.push({ id: uid(), name: a.name, assetId: a.id, start, in: 0, out: a.duration, loop: false, length: a.duration, vol: 0.85, pan: 0, mute, solo: false, fx: { order: [...p.live.fx.order], on: {}, amt: {} } }) })
  }
  level(id: string) {
    const m = this.mixer?.strips.get(id)?.meter
    if (!m) return 0
    const d = new Uint8Array(m.fftSize)
    m.getByteTimeDomainData(d)
    let peak = 0
    for (const v of d) peak = Math.max(peak, Math.abs(v - 128))
    return peak / 128
  }
  loopBeats(i: number, beats: number) {
    const d = this.decks[i], a = store.get().decks[i].assetId
    if (!d.buffer || !a) return
    void idb.get<Asset>('assets', a).then(asset => {
      const beat = 60 / (asset?.bpm || 120), first = asset?.beat ?? 0
      const from = first + Math.floor((d.position() - first) / beat * (beats < 1 ? 1 / beats : 1)) * beat * Math.min(beats, 1)
      d.setLoop(Math.max(0, from), Math.max(0, from) + beat * beats)
    })
  }
  /** Match this deck's tempo and beat phase to the other one */
  async beatSync(i: 0 | 1) {
    const p = store.get(), o = 1 - i
    const [me, other] = await Promise.all([p.decks[i], p.decks[o]].map(d => d.assetId ? idb.get<Asset>('assets', d.assetId) : undefined))
    if (!me?.bpm || !other?.bpm) return
    let rate = other.bpm * p.decks[o].rate / me.bpm
    while (rate > 1.42) rate /= 2
    while (rate < 0.71) rate *= 2
    store.set(q => { q.decks[i].rate = rate; q.decks[i].range = Math.max(q.decks[i].range, Math.abs(rate - 1)) })
    if (this.decks[o].playing) {
      const beat = 60 / me.bpm, phase = (((this.decks[o].position() - other.beat) / (60 / other.bpm)) % 1 + 1) % 1
      const mine = (this.decks[i].position() - me.beat) / beat
      this.decks[i].seek(me.beat + (Math.round(mine - phase) + phase) * beat)
    }
  }
}
export const engine = new Engine()
export { barSeconds, songBars, trackLength }
