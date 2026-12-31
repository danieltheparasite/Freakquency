import { useState } from 'react'
import { fxAmount, type FxState } from '../audio/fx'
import { store, useProject, type Project } from '../state'
import { Knob, Meter } from './controls'
import { FX_NAMES } from './Blocks'

function rack(p: Project, id: string): FxState | undefined {
  if (id === 'master') return p.master.fx
  if (id === 'live') return p.live.fx
  if (id.startsWith('deck')) return p.decks[+id[4]].fx
  return p.blocks.find(b => b.id === id)?.fx ?? p.tracks.find(t => t.id === id)?.fx
}

export default function Fx() {
  const p = useProject()
  const [target, setTarget] = useState('master')
  const targets = [['master', 'Everything'], ['live', 'Keys and pads'], ['deck0', 'Deck A'], ['deck1', 'Deck B'], ...p.tracks.map(t => [t.id, t.name]), ...p.blocks.map(b => [b.id, b.name])]
  const id = rack(p, target) ? target : 'master'
  const fx = rack(p, id)!
  const set = (fn: (f: FxState) => void, tag?: string) => store.set(q => fn(rack(q, id)!), tag)
  const move = (i: number, d: number) => set(f => { const j = i + d; if (j >= 0 && j < f.order.length) [f.order[i], f.order[j]] = [f.order[j], f.order[i]] })
  const shown = p.mode === 0 ? fx.order.filter(n => ['reverb', 'delay', 'distortion', 'lowpass', 'crush', 'chorus'].includes(n)) : fx.order
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1">
        {targets.map(([t, name]) => <button key={t} className={`key text-xs ${id === t ? 'lit' : ''}`} aria-pressed={id === t} data-label={`Effects on ${name}`} onClick={() => setTarget(t)}>{name}</button>)}
      </div>
      <div className="flex flex-wrap items-stretch gap-2">
        {shown.map((n, i) => (
          <div key={n} className="well flex w-[104px] flex-col items-center gap-3 p-2">
            <button className={`key dark w-full !px-1 text-xs ${fx.on[n] ? 'on' : ''}`} aria-pressed={!!fx.on[n]} data-label={FX_NAMES[n]} onClick={() => set(f => (f.on[n] = !f.on[n]))}>{FX_NAMES[n]}</button>
            <Knob label={n === 'pitch' ? 'Semitones' : 'Amount'} value={fxAmount(fx, n)} def={n === 'pitch' ? 0.5 : 0.4}
              fmt={v => (n === 'pitch' ? String(Math.round(v * 24 - 12)) : String(Math.round(v * 100)))} onChange={v => set(f => { f.amt[n] = v; f.on[n] = true }, id + n)} />
            {p.mode === 2 && <div className="flex gap-1">
              <button className="key !min-h-6 !min-w-6 !px-1" data-label="Earlier in chain" aria-label="Move earlier" onClick={() => move(i, -1)}>‹</button>
              <button className="key !min-h-6 !min-w-6 !px-1" data-label="Later in chain" aria-label="Move later" onClick={() => move(i, 1)}>›</button>
            </div>}
          </div>
        ))}
        {p.mode > 0 && <div className="flex items-end gap-3 rounded-xl bg-slab p-3 text-white">
          <Knob label="Master low" min={-18} max={12} def={0} value={p.master.low} fmt={v => String(Math.round(v))} onChange={v => store.set(q => (q.master.low = v), 'mlow')} />
          <Knob label="Master high" min={-18} max={12} def={0} value={p.master.high} fmt={v => String(Math.round(v))} onChange={v => store.set(q => (q.master.high = v), 'mhigh')} />
          {id !== 'master' && <Meter id={id} />}
        </div>}
      </div>
    </div>
  )
}
