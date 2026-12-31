import { useEffect, useRef, useState } from 'react'
import { barSeconds, buffers, engine, songBars, trackLength } from '../audio/engine'
import { peaks, wav } from '../audio/render'
import { idb, store, uid, useProject, type Asset, type Track } from '../state'
import { Fader, Knob, Meter, useEngine, useFrame } from './controls'
import { download } from './files'

const TINTS = ['#ff4f8b', '#3d9bff', '#29d9c2', '#ffb224', '#9b7bff', '#a6e22e']
const edit = (id: string, fn: (t: Track) => void, tag = uid()) => store.set(p => fn(p.tracks.find(t => t.id === id)!), tag)

function Wave({ t }: { t: Track }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const buf = buffers.get(t.assetId)
  useEffect(() => {
    const c = ref.current
    if (!c || !buf) return
    const all = peaks(buf, 1000), region = t.out - t.in, total = trackLength(t)
    c.width = 1000; c.height = 40
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    for (let x = 0; x < 1000; x += 2) {
      const s = t.in + ((x / 1000) * total) % region
      const v = Math.max(1, all[Math.min(999, Math.floor(s / buf.duration * 1000))] * 38)
      g.fillRect(x, 20 - v / 2, 1, v)
    }
  }, [buf, t.in, t.out, t.length, t.loop])
  return <canvas ref={ref} className="pointer-events-none h-full w-full opacity-80" />
}

function Row({ t, i, span, end, hold }: { t: Track; i: number; span: number; end: number; hold: (span: number) => void }) {
  const p = useProject()
  const lane = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; t: Track; part: string; tag: string } | null>(null)
  const beat = 60 / p.bpm
  const full = buffers.get(t.assetId)?.duration ?? t.out

  const down = (e: React.PointerEvent, part: string) => {
    e.stopPropagation()
    drag.current = { x: e.clientX, t, part, tag: uid() }
    lane.current!.setPointerCapture(e.pointerId)
    hold(span) // keep the ruler still while dragging
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const delta = (e.clientX - d.x) / lane.current!.clientWidth * span, o = d.t
    const snap = (v: number) => (e.altKey ? v : Math.round(v / beat * 4) * beat / 4)
    edit(t.id, c => {
      if (d.part === 'move') c.start = Math.max(0, snap(o.start + delta))
      if (d.part === 'left') {
        const by = Math.max(-Math.min(o.in, o.start), Math.min(delta, o.out - o.in - 0.05))
        c.in = o.in + by; c.start = o.start + by; c.length = Math.max(c.out - c.in, trackLength(o) - by)
      }
      if (d.part === 'right') {
        if (o.loop) c.length = Math.max(o.out - o.in, snap(o.length + delta))
        else c.out = Math.max(o.in + 0.05, Math.min(full, o.out + delta))
      }
    }, d.tag)
  }
  const split = () => {
    const at = engine.position() - t.start
    if (at <= 0.05 || at >= (t.out - t.in) - 0.05) return
    store.set(q => {
      const c = q.tracks.find(x => x.id === t.id)!
      q.tracks.splice(q.tracks.indexOf(c) + 1, 0, { ...structuredClone(c), id: uid(), start: t.start + at, in: t.in + at, loop: false })
      c.out = t.in + at; c.loop = false
    })
  }
  return (
    <div className="grid grid-cols-1 gap-1 sm:grid-cols-[210px_minmax(0,1fr)]" style={{ '--c': TINTS[i % TINTS.length] } as React.CSSProperties}>
      <div className="well flex items-center gap-2 p-2">
        <Meter id={t.id} />
        <div className="min-w-0 flex-1">
          <input className="w-full truncate bg-transparent text-xs font-bold" value={t.name} aria-label="Track name" data-label="Rename" onChange={e => edit(t.id, c => (c.name = e.target.value), 'tn' + t.id)} />
          <div className="flex items-center gap-1">
            <button className={`key !min-h-6 !min-w-6 !px-1 text-xs ${t.mute ? 'on' : ''}`} data-label="Mute" aria-pressed={t.mute} onClick={() => edit(t.id, c => (c.mute = !c.mute))}>M</button>
            <button className={`key !min-h-6 !min-w-6 !px-1 text-xs ${t.solo ? 'lit' : ''}`} data-label="Solo" aria-pressed={t.solo} onClick={() => edit(t.id, c => (c.solo = !c.solo))}>S</button>
            <button className={`key !min-h-6 !min-w-6 !px-1 text-xs ${t.loop ? 'lit' : ''}`} data-label="Loop, then drag the right edge" aria-pressed={t.loop} onClick={() => edit(t.id, c => { c.loop = !c.loop; c.length = c.loop ? (c.out - c.in) * 2 : c.out - c.in })}>⟳</button>
            <Fader className="min-w-0 flex-1" label="Track volume" value={t.vol} onChange={v => edit(t.id, c => (c.vol = v), 'tv' + t.id)} />
          </div>
          <div className="mt-1 flex gap-1">
            {p.mode > 0 && <button className="key !min-h-6 !px-1 text-xs" data-label="Split at playhead" onClick={split}>✂</button>}
            <button className="key !min-h-6 !px-1 text-xs" data-label="Duplicate" onClick={() => store.set(q => { q.tracks.push({ ...structuredClone(t), id: uid() }) })}>⧉</button>
            <button className="key !min-h-6 !px-1 text-xs" data-label="Download original as WAV" onClick={async () => { await engine.boot(); const b = await engine.buffer(t.assetId); if (b) download(wav(b), t.name + '.wav') }}>⤓</button>
            <button className="key !min-h-6 !px-1 text-xs" data-label="Remove track" onClick={() => store.set(q => (q.tracks = q.tracks.filter(x => x.id !== t.id)))}>✕</button>
          </div>
        </div>
        {p.mode === 2 && <Knob label="Pan" size={28} min={-1} max={1} def={0} value={t.pan} fmt={v => v.toFixed(1)} onChange={v => edit(t.id, c => (c.pan = v), 'tp' + t.id)} />}
      </div>
      <div ref={lane} className="relative min-h-[84px] overflow-hidden rounded-xl bg-well" onPointerMove={move} onPointerUp={() => { drag.current = null; hold(0) }} onPointerCancel={() => { drag.current = null; hold(0) }}>
        {end < span && <div className="absolute inset-y-0 right-0 border-l border-signal bg-white/5" style={{ left: `${end / span * 100}%` }} />}
        <div className={`clip ${t.mute ? 'opacity-40' : ''}`} style={{ left: `${t.start / span * 100}%`, width: `${trackLength(t) / span * 100}%` }} data-label={t.name} onPointerDown={e => down(e, 'move')}>
          <Wave t={t} />
          <span className="trim left-0" data-label="Trim start" onPointerDown={e => down(e, 'left')} />
          <span className="trim right-0" data-label={t.loop ? 'Loop length' : 'Trim end'} onPointerDown={e => down(e, 'right')} />
        </div>
      </div>
    </div>
  )
}

export default function Tracks() {
  const p = useProject()
  useEngine()
  const head = useRef<HTMLDivElement>(null)
  const [held, hold] = useState(0)
  // two spare bars past the end leave room to drag clips later
  const bars = songBars(p), span = held || (bars + 2) * barSeconds(p), shown = Math.round(span / barSeconds(p))
  useFrame(() => { if (head.current) head.current.style.left = `${(engine.ready ? engine.position() : 0) / span * 100}%` })
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="cap">Song length</span>
        <button className="key" data-label="Fewer bars" aria-label="Fewer bars" onClick={() => store.set(q => (q.bars = Math.max(1, q.bars - 1)), 'bars')}>−</button>
        <span className="screen dot grid min-h-8 place-items-center px-3 text-lg" data-label="Bars">{bars}</span>
        <button className="key" data-label="More bars" aria-label="More bars" onClick={() => store.set(q => (q.bars = Math.min(256, q.bars + 4)), 'bars')}>＋</button>
      </div>
      <div className="grid sm:grid-cols-[210px_minmax(0,1fr)] sm:gap-1">
        <span className="hidden sm:block" />
        <div className="relative h-4 text-[10px] opacity-60">
          {Array.from({ length: shown }, (_, n) => n % Math.ceil(shown / 16) === 0 && <span key={n} className="absolute" style={{ left: `${n / shown * 100}%` }}>{n + 1}</span>)}
          <div ref={head} className="absolute top-0 h-4 w-[2px] bg-signal" />
        </div>
      </div>
      {p.tracks.map((t, i) => <Row key={t.id} t={t} i={i} span={span} end={bars * barSeconds(p)} hold={hold} />)}
      {!p.tracks.length && <div className="drop p-10"
        onDragOver={e => e.preventDefault()} onDrop={async e => { const id = e.dataTransfer.getData('text/asset'); if (!id) return; e.preventDefault(); await engine.boot(); await engine.buffer(id); const a = await idb.get<Asset>('assets', id); if (a) engine.addTrack(a) }}>
        Record a take, or add a song from your library.</div>}
    </div>
  )
}
