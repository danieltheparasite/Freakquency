import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { engine } from '../audio/engine'
import { euclid, isMelodic } from '../audio/mixer'
import { FX } from '../audio/fx'
import { DRUMS, INSTRUMENTS, noteName } from '../audio/synth'
import { newBlock, store, uid, useProject, type Asset, type Block, type BlockType } from '../state'
import { useLibrary } from './Crate'
import { calm, COLORS, Knob, Meter, useEngine, useFrame } from './controls'

export const FX_NAMES: Record<string, string> = { pitch: 'Pitch', distortion: 'Drive', crush: 'Crush', highpass: 'High pass', lowpass: 'Low pass', chorus: 'Chorus', flanger: 'Flanger', delay: 'Echo', reverb: 'Space' }

export function useStep() {
  const [step, set] = useState(-1)
  useFrame(() => set(engine.ready && engine.playing ? Math.floor(engine.position() * store.get().bpm / 15 + 0.001) : -1))
  return step
}
const edit = (id: string, fn: (b: Block) => void, tag = uid()) => store.set(p => fn(p.blocks.find(b => b.id === id)!), tag)

function Slab({ b, step, selected, onRoll }: { b: Block; step: number; selected: boolean; onRoll: () => void }) {
  const p = useProject()
  useEngine()
  const assets = useLibrary().filter(i => i.kind === 'audio') as Asset[]
  const [page, setPage] = useState(0)
  const pages = Math.ceil(b.steps.length / 16), pg = Math.min(page, pages - 1)
  const here = step < 0 ? -1 : b.type === 'rhythm' ? step % 16 : step % b.steps.length
  // ripple outwards from the tapped pad across the 4x4 surface
  const surface = useRef<HTMLDivElement>(null)
  const ripple = (from: number) => { if (!calm() && surface.current) gsap.fromTo(surface.current.children, { scale: 0.78 }, { scale: 1, duration: 0.3, ease: 'back.out(2)', overwrite: true, stagger: { grid: [4, 4], from, amount: 0.18 } }) }
  const toggle = (i: number) => {
    ripple(i % 16)
    void engine.boot()
    edit(b.id, x => { x.steps[i] = x.steps[i].length ? [] : [x.type === 'sample' ? i % 16 : x.type === 'drum' ? 1 : x.root] })
  }
  const recording = engine.recordTo === b.id
  const routes = p.blocks.filter(f => f.type === 'fx')
  return (
    <div className={`slab dark-ui ${b.on ? '' : 'off'}`} style={{ '--c': COLORS[b.type] } as React.CSSProperties}>
      <div className="flex h-6 items-center gap-2">
        <button className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: b.on ? 'var(--c)' : '#555', boxShadow: b.on ? '0 0 8px var(--c)' : 'none' }} data-label={b.on ? 'Turn off' : 'Turn on'} aria-pressed={b.on} aria-label={`${b.name} power`} onClick={() => edit(b.id, x => (x.on = !x.on))} />
        <input className="wide min-w-0 flex-1 truncate bg-transparent text-sm" value={b.name} aria-label="Block name" data-label="Rename" onChange={e => edit(b.id, x => (x.name = e.target.value), 'name' + b.id)} />
        {b.type !== 'fx' && <button className={`text-xs font-bold ${b.solo ? 'text-mint' : 'opacity-50'}`} data-label="Solo" aria-pressed={b.solo} onClick={() => edit(b.id, x => (x.solo = !x.solo))}>S</button>}
        <button className="opacity-50" data-label="Remove block" aria-label="Remove block" onClick={() => store.set(q => { q.blocks = q.blocks.filter(x => x.id !== b.id); q.blocks.forEach(x => { if (x.route === b.id) x.route = 'master' }) })}>✕</button>
      </div>

      {b.type === 'fx' ? (
        <div className="grid grid-cols-3 gap-1">
          {FX.map(n => <button key={n} className={`pad !aspect-square text-[9px] font-bold ${b.fx.on[n] ? 'set text-black' : ''}`} aria-pressed={!!b.fx.on[n]} data-label={FX_NAMES[n]} onClick={() => edit(b.id, x => (x.fx.on[n] = !x.fx.on[n]))}>{FX_NAMES[n]}</button>)}
        </div>
      ) : (
        <div ref={surface} className="pads">
          {Array.from({ length: 16 }, (_, k) => {
            const i = pg * 16 + k
            const on = b.type === 'rhythm' ? euclid(b.hits, b.rotate, k) : !!b.steps[i]?.length
            const label = b.type === 'rhythm' ? `Step ${k + 1}` : isMelodic(b) && on ? b.steps[i].map(noteName).join(' ') : b.type === 'sample' ? `Slice ${(b.steps[i]?.[0] ?? k % 16) + 1}` : `Step ${i + 1}`
            return <button key={k} className={`pad ${on ? 'set' : ''} ${here === i ? 'now' : ''}`} aria-label={label} aria-pressed={on} data-label={label} disabled={b.type === 'rhythm'} onClick={() => toggle(i)} />
          })}
        </div>
      )}
      {pages > 1 && <div className="flex justify-center gap-1">{Array.from({ length: pages }, (_, n) => <button key={n} data-label={`Bar ${n + 1}`} aria-label={`Bar ${n + 1}`} className="h-2 w-6 rounded" style={{ background: n === pg ? '#fff' : here >= 0 && Math.floor(here / 16) === n ? 'var(--c)' : '#555' }} onClick={() => setPage(n)} />)}</div>}

      {(b.type === 'drum' || b.type === 'rhythm') && <select className="field text-xs" aria-label="Drum sound" data-label="Sound" value={b.voice} onChange={e => edit(b.id, x => (x.voice = e.target.value as Block['voice']))}>{DRUMS.map(d => <option key={d}>{d}</option>)}</select>}
      {isMelodic(b) && <select className="field text-xs" aria-label="Instrument" data-label="Instrument" value={b.inst} onChange={e => edit(b.id, x => (x.inst = e.target.value))}>{INSTRUMENTS.filter(i => i.kind !== 'drum').map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select>}
      {b.type === 'sample' && <select className="field text-xs" aria-label="Sample" data-label="Sample" value={b.assetId ?? ''} onChange={async e => { const id = e.target.value; await engine.boot(); await engine.buffer(id); edit(b.id, x => (x.assetId = id)) }}>
        <option value="" disabled>Choose audio</option>{assets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select>}

      <div className="flex items-end justify-between gap-1">
        {b.type === 'fx'
          ? FX.filter(n => b.fx.on[n]).slice(0, 3).map(n => <Knob key={n} label={FX_NAMES[n]} size={32} value={b.fx.amt[n] ?? (n === 'pitch' ? 0.5 : 0.4)} onChange={v => edit(b.id, x => (x.fx.amt[n] = v), b.id + n)} />)
          : <><Knob label="Level" size={32} value={b.vol} onChange={v => edit(b.id, x => (x.vol = v), 'vol' + b.id)} />
            {b.type === 'rhythm' ? <>
              <Knob label="Hits" size={32} max={16} value={b.hits} fmt={v => String(Math.round(v))} onChange={v => edit(b.id, x => (x.hits = Math.round(v)), 'hits' + b.id)} />
              <Knob label="Turn" size={32} max={15} value={b.rotate} fmt={v => String(Math.round(v))} onChange={v => edit(b.id, x => (x.rotate = Math.round(v)), 'rot' + b.id)} />
            </> : p.mode > 0 && <Knob label="Pan" size={32} min={-1} max={1} def={0} value={b.pan} fmt={v => v.toFixed(1)} onChange={v => edit(b.id, x => (x.pan = v), 'pan' + b.id)} />}
          </>}
        <Meter id={b.id} />
      </div>

      {p.mode > 0 && b.type !== 'fx' && <div className="mt-auto grid grid-cols-2 gap-1.5 border-t border-white/10 pt-3">
        {isMelodic(b) && <button className={`key dark !min-h-7 ${selected ? 'on' : ''}`} data-label="Piano roll" onClick={onRoll}>Roll</button>}
        {(isMelodic(b) || b.type === 'drum') && <button className={`key dark !min-h-7 ${recording ? 'on' : ''}`} data-label="Record what you play into this block" aria-pressed={recording}
          onClick={async () => { await engine.boot(); engine.recordTo = recording ? '' : b.id; if (!recording && !engine.playing) await engine.toggle(); setPage(pg) }}>● In</button>}
        {b.type !== 'rhythm' && <button className="key dark !min-h-7" data-label="Pattern length" onClick={() => edit(b.id, x => {
          const n = x.steps.length >= 64 ? 16 : x.steps.length * 2
          x.steps = Array.from({ length: n }, (_, i) => x.steps[i % x.steps.length]?.slice() ?? [])
        })}>{b.steps.length / 16} bar</button>}
        <button className="key dark !min-h-7" data-label="Duplicate" onClick={() => store.set(q => { q.blocks.push({ ...structuredClone(b), id: uid() }) })}>Copy</button>
      </div>}
      {p.mode > 0 && b.type !== 'fx' && routes.length > 0 && <select className="field text-xs" aria-label="Output" data-label="Route output" value={b.route} onChange={e => edit(b.id, x => (x.route = e.target.value))}>
        <option value="master">→ Master</option>{routes.map(f => <option key={f.id} value={f.id}>→ {f.name}</option>)}</select>}
    </div>
  )
}

function Roll({ b, step }: { b: Block; step: number }) {
  const low = b.root - 5
  const rows = Array.from({ length: 25 }, (_, i) => low + 24 - i)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.scrollTo({ top: 120 }) }, [b.id])
  const here = step < 0 ? -1 : step % b.steps.length
  const shift = (d: number) => edit(b.id, x => (x.root = Math.max(24, Math.min(84, x.root + d))))
  return (
    <div className="dark-ui rounded-xl bg-slab p-2 text-white" style={{ '--c': COLORS[b.type] } as React.CSSProperties}>
      <div className="mb-2 flex items-center gap-2">
        <span className="dot">{b.name}</span>
        <button className="key dark ml-auto text-xs" data-label="Octave down" onClick={() => shift(-12)}>− oct</button>
        <button className="key dark text-xs" data-label="Octave up" onClick={() => shift(12)}>＋ oct</button>
        <button className="key dark text-xs" data-label="Clear notes" onClick={() => edit(b.id, x => (x.steps = x.steps.map(() => [])))}>Clear</button>
      </div>
      <div ref={box} className="max-h-60 overflow-auto">
        <div className="grid gap-[2px]" style={{ gridTemplateColumns: `38px repeat(${b.steps.length}, minmax(20px, 1fr))` }}>
          {rows.map(n => <div key={n} className="contents">
            <span className="sticky left-0 z-10 bg-slab text-[10px] opacity-70">{noteName(n)}</span>
            {b.steps.map((notes, i) => {
              const on = notes.includes(n)
              return <button key={i} aria-label={`${noteName(n)} step ${i + 1}`} aria-pressed={on} data-label={noteName(n)}
                className={`h-4 rounded-[3px] ${i === here ? 'brightness-200' : ''}`}
                style={{ background: on ? 'var(--c)' : noteName(n).includes('#') ? '#0d0e10' : i % 4 ? '#2b2e34' : '#383c43' }}
                onClick={() => { edit(b.id, x => (x.steps[i] = on ? x.steps[i].filter(v => v !== n) : [...x.steps[i], n])); if (!on) void engine.audition(n, b.inst) }} />
            })}
          </div>)}
        </div>
      </div>
    </div>
  )
}

export default function Blocks() {
  const p = useProject()
  const step = useStep()
  const [roll, setRoll] = useState('')
  const open = p.blocks.find(b => b.id === roll && isMelodic(b))
  const types: BlockType[] = ['drum', 'bass', 'melody', 'synth', 'sample', 'rhythm', 'fx']
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="cap mr-1">Add block</span>
        {types.map(t => <button key={t} className="key text-xs capitalize" data-label={`Add ${t} block`} onClick={() => store.set(q => q.blocks.push(newBlock(t)))}>
          <span className="h-2 w-2 rounded-full" style={{ background: COLORS[t] }} />{t === 'fx' ? 'effect' : t}</button>)}
      </div>
      <div className="flex snap-x gap-4 overflow-x-auto px-1 pb-6 pt-1">
        {p.blocks.map(b => <Slab key={b.id} b={b} step={step} selected={roll === b.id} onRoll={() => setRoll(roll === b.id ? '' : b.id)} />)}
        {!p.blocks.length && <p className="cap p-6">Add a block to start a beat.</p>}
      </div>
      {open && <Roll b={open} step={step} />}
    </div>
  )
}
