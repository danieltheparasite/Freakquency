import { useEffect, useRef, useState } from 'react'
import { engine } from '../audio/engine'
import { patchFor } from '../audio/mixer'
import { DRUMS, INSTRUMENTS, instrument, noteName, type Patch } from '../audio/synth'
import { KEYMAP, store, useProject } from '../state'
import gsap from 'gsap'
import { calm, COLORS, Fader, Knob, Seg, useEngine } from './controls'

const BLACK = [1, 3, 6, 8, 10]
const PAD_COLORS = [COLORS.drum, COLORS.synth, COLORS.bass, COLORS.melody, COLORS.rhythm, COLORS.sample, '#ff6a3d', COLORS.fx]

function Piano({ remap, setTarget, target }: { remap: boolean; target: number | null; setTarget: (n: number) => void }) {
  const p = useProject()
  useEngine()
  const [wide, setWide] = useState(innerWidth >= 700)
  useEffect(() => { const f = () => setWide(innerWidth >= 700); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  const base = 12 * (p.octave + 1)
  const notes = Array.from({ length: wide ? 25 : 13 }, (_, i) => base + i)
  const whites = notes.filter(n => !BLACK.includes(n % 12))
  const letter = (n: number) => Object.entries(p.keymap).find(([, s]) => s === n - base)?.[0].replace(/^Key|^Digit/, '') ?? ''
  const pointers = useRef(new Map<number, number>())

  const at = (e: React.PointerEvent) => Number(document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-note]')?.dataset.note ?? NaN)
  const move = (e: React.PointerEvent, down = false) => {
    const held = pointers.current.get(e.pointerId)
    if (!down && held === undefined) return
    const n = at(e)
    if (n === held) return
    if (held !== undefined) { engine.noteOff(held); pointers.current.delete(e.pointerId) }
    if (!Number.isNaN(n)) { pointers.current.set(e.pointerId, n); void engine.noteOn(n) }
  }
  const up = (e: React.PointerEvent) => {
    const held = pointers.current.get(e.pointerId)
    if (held !== undefined) engine.noteOff(held)
    pointers.current.delete(e.pointerId)
  }
  const key = (n: number, cls: string, style?: React.CSSProperties) =>
    <button key={n} data-note={n} data-label={noteName(n)} aria-label={noteName(n)} style={style}
      className={`${cls} ${engine.held.has(n) || (remap && target === n - base) ? 'down' : ''}`}
      onKeyDown={e => { if (e.key === 'Enter' && !e.repeat) void engine.noteOn(n) }} onKeyUp={e => e.key === 'Enter' && engine.noteOff(n)} onBlur={() => engine.held.has(n) && engine.noteOff(n)}>
      {letter(n)}
    </button>

  return (
    <div className="piano"><div className="keybed"
      onPointerDown={e => { if (remap) { const n = at(e); if (!Number.isNaN(n)) setTarget(n - base); return } e.currentTarget.setPointerCapture(e.pointerId); move(e, true) }}
      onPointerMove={e => move(e)} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
      {whites.map(n => key(n, 'white'))}
      {notes.filter(n => BLACK.includes(n % 12)).map(n =>
        key(n, 'black', { left: `${(whites.filter(w => w < n).length - 0.3) / whites.length * 100}%`, width: `${60 / whites.length}%` }))}
    </div></div>
  )
}

function Pads() {
  const [hit, setHit] = useState<string>('')
  const timer = useRef(0)
  useEffect(() => {
    const flash = (e: Event) => { setHit((e as CustomEvent).detail); clearTimeout(timer.current); timer.current = window.setTimeout(() => setHit(''), 110) }
    addEventListener('pad', flash)
    return () => removeEventListener('pad', flash)
  }, [])
  return (
    <div className="grid grid-cols-4 content-start gap-2">
      {DRUMS.map((d, i) => (
        <button key={d} className={`drum ${hit === d ? 'hit' : ''}`} style={{ '--c': PAD_COLORS[i] } as React.CSSProperties} data-label={`${d} (${i + 1})`} aria-label={d}
          onPointerDown={e => { hitPad(d); if (!calm()) gsap.fromTo(e.currentTarget, { scale: 0.93 }, { scale: 1, duration: 0.35, ease: 'back.out(3)' }) }} onKeyDown={e => e.key === 'Enter' && hitPad(d)}>
          <span className="flex w-full items-center justify-between"><b className="h-1 w-5 rounded-full" /><span className="kbd">{i + 1}</span></span>{d}
        </button>
      ))}
    </div>
  )
}
export function hitPad(d: (typeof DRUMS)[number]) { void engine.hit(d); dispatchEvent(new CustomEvent('pad', { detail: d })) }

const PARAMS: [keyof Patch, string, number, number][] = [
  ['a', 'Attack', 0.001, 2], ['d', 'Decay', 0.02, 3], ['s', 'Sustain', 0, 1], ['r', 'Release', 0.02, 3], ['cutoff', 'Cutoff', 100, 12000], ['res', 'Resonance', 0, 18],
  ['env', 'Filter env', -3, 4], ['voices', 'Voices', 1, 6], ['detune', 'Detune', 0, 50], ['vib', 'Vibrato', 0, 100], ['vibRate', 'Vib speed', 0.5, 15], ['level', 'Level', 0.02, 0.8],
]
function SynthEditor() {
  const p = useProject(), inst = instrument(p.inst), patch = patchFor(p, p.inst)
  if (inst.kind === 'drum') return null
  const set = (k: keyof Patch, v: number | string) => store.set(q => { q.patches[q.inst] = { ...q.patches[q.inst], [k]: v } }, 'patch' + k)
  return (
    <div className="flex flex-wrap items-end gap-3">
      {inst.kind === 'sub' && <select className="field" aria-label="Waveform" data-label="Waveform" value={patch.wave} onChange={e => set('wave', e.target.value)}>
        {['sine', 'triangle', 'sawtooth', 'square'].map(w => <option key={w}>{w}</option>)}</select>}
      {PARAMS.filter(([k]) => inst.kind === 'sub' || !['voices', 'detune'].includes(k)).map(([k, name, min, max]) =>
        <Knob key={k} label={name} size={34} min={min} max={max} def={inst.patch[k] as number} value={patch[k] as number}
          fmt={v => v.toFixed(max > 50 ? 0 : 2)} onChange={v => set(k, k === 'voices' ? Math.round(v) : v)} />)}
      <button className="key text-xs" data-label="Restore preset" onClick={() => store.set(q => { delete q.patches[q.inst] })}>Reset</button>
    </div>
  )
}

export default function Keys() {
  const p = useProject()
  useEngine()
  const [remap, setRemap] = useState(false)
  const [target, setTarget] = useState<number | null>(null)
  useEffect(() => {
    if (!remap || target === null) return
    const f = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.code !== 'Escape') store.set(q => {
        for (const [c, s] of Object.entries(q.keymap)) if (s === target) delete q.keymap[c]
        q.keymap[e.code] = target
      })
      setTarget(null)
    }
    addEventListener('keydown', f, true)
    return () => removeEventListener('keydown', f, true)
  }, [remap, target])
  const octave = (d: number) => { engine.panic(); store.set(q => (q.octave = Math.max(1, Math.min(6, q.octave + d))), '') }
  const groups = [...new Set(INSTRUMENTS.map(i => i.group))]
  const [group, setGroup] = useState(() => instrument(store.get().inst).group)
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => { if (!calm() && chips.current) gsap.fromTo(chips.current.children, { y: 8, opacity: 0 }, { y: 0, opacity: 1, stagger: 0.025, duration: 0.25, ease: 'power2.out' }) }, [group])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Seg value={group} options={groups.map(g => ({ value: g, label: g }))} onChange={setGroup} />
        <div ref={chips} className="flex flex-wrap gap-2">
          {INSTRUMENTS.filter(i => i.group === group).map(i => <button key={i.id} className={`key ${p.inst === i.id ? 'lit' : ''}`} aria-pressed={p.inst === i.id}
            data-label={i.name} onClick={() => { engine.panic(); store.set(q => (q.inst = i.id), '') }}>{i.name}</button>)}
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[272px_minmax(0,1fr)]">
        <Pads />
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <button className="key" data-label="Octave down (Z)" aria-label="Octave down" onClick={() => octave(-1)}>−</button>
            <span className="screen dot grid min-h-8 place-items-center px-3 text-lg" data-label="Octave">C{p.octave}</span>
            <button className="key" data-label="Octave up (X)" aria-label="Octave up" onClick={() => octave(1)}>＋</button>
            <button className={`key text-xs ${engine.sustain ? 'on' : ''}`} data-label="Sustain (hold Shift)" aria-pressed={engine.sustain} onClick={() => engine.setSustain(!engine.sustain)}>Sustain <span className="kbd">⇧</span></button>
            <Fader label="Instrument volume" className="w-28" value={p.live.vol} onChange={v => store.set(q => (q.live.vol = v), 'livevol')} />
            {p.mode > 0 && <>
              <button className={`key ml-auto text-xs ${remap ? 'on' : ''}`} data-label="Click a key, then press a letter" onClick={() => { setRemap(!remap); setTarget(null) }}>{remap ? (target === null ? 'Pick a key' : 'Press a letter') : 'Remap'}</button>
              {remap && <button className="key text-xs" data-label="Default mapping" onClick={() => store.set(q => (q.keymap = { ...KEYMAP }))}>Reset</button>}
            </>}
          </div>
          <Piano remap={remap} target={target} setTarget={setTarget} />
        </div>
      </div>
      {p.mode === 2 && <SynthEditor />}
    </div>
  )
}
