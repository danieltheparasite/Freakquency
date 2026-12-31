import { useEffect, useMemo, useRef, useState } from 'react'
import { engine } from '../audio/engine'
import { peaks } from '../audio/render'
import { idb, store, useProject, type Asset, type DeckSet } from '../state'
import { loadDeck } from './Crate'
import { DECK, Fader, Knob, Meter, time, useEngine, useFrame } from './controls'
import { YouTube, type Player } from './youtube'

const L = ['A', 'B']
const edit = (i: number, key: string, fn: (d: DeckSet) => void) => store.set(p => fn(p.decks[i]), `deck${i}${key}`)

function useAsset(id?: string) {
  const [a, set] = useState<Asset>()
  useEffect(() => { set(undefined); if (id) void idb.get<Asset>('assets', id).then(set) }, [id])
  return a
}

function Deck({ i }: { i: 0 | 1 }) {
  const p = useProject()
  useEngine()
  const d = p.decks[i], mode = p.mode
  const deck = engine.decks?.[i]
  const asset = useAsset(d.assetId)
  const [yt, setYt] = useState<Player | null>(null)
  const [ytPlaying, setYtPlaying] = useState(false)
  const [ytLoop, setYtLoop] = useState<[number, number] | null>(null)
  const [loopIn, setLoopIn] = useState<number | null>(null)
  const platter = useRef<HTMLDivElement>(null), arm = useRef<HTMLDivElement>(null), wave = useRef<HTMLCanvasElement>(null), clock = useRef<HTMLDivElement>(null)
  const data = useMemo(() => (deck?.buffer ? peaks(deck.buffer, 240) : null), [deck?.buffer])
  const scrub = useRef<{ a: number; t: number } | null>(null)

  const playing = d.yt ? ytPlaying : !!deck?.playing
  const position = () => (d.yt ? yt?.getCurrentTime() ?? 0 : deck?.position() ?? 0)
  const seek = (t: number) => { if (d.yt) yt?.seekTo(t, true); else deck?.seek(t) }
  const loaded = d.yt ? !!yt : !!deck?.buffer

  const toggle = async () => {
    await engine.boot()
    if (d.yt) { if (ytPlaying) yt?.pauseVideo(); else yt?.playVideo() }
    else if (engine.decks[i].playing) engine.decks[i].pause()
    else engine.decks[i].play()
  }
  const stop = () => { if (d.yt) { yt?.pauseVideo(); yt?.seekTo(0, true) } else deck?.stop() }

  // streamed decks only take volume and speed
  const volume = d.vol * d.trim * Math.cos((i ? 1 - p.cross : p.cross) * Math.PI / 2) * p.master.vol
  useEffect(() => { yt?.setVolume(Math.round(Math.min(1, volume) * 100)) }, [yt, volume])
  useEffect(() => { yt?.setPlaybackRate(Math.round(d.rate * 20) / 20) }, [yt, d.rate])
  useEffect(() => { setYtLoop(null); setLoopIn(null); setYtPlaying(false) }, [d.yt?.ytId, d.assetId])

  useFrame(() => {
    const t = position()
    const dur = d.yt ? yt?.getDuration() || 0 : deck?.duration ?? 0
    if (yt) {
      const is = yt.getPlayerState?.() === 1
      if (is !== ytPlaying) setYtPlaying(is)
      if (ytLoop && t >= ytLoop[1]) yt.seekTo(ytLoop[0], true)
    }
    if (platter.current) platter.current.style.transform = `rotate(${(t * 198) % 360}deg)`
    if (arm.current) arm.current.style.transform = `rotate(${dur && (playing || t > 0) ? 22 + (t / dur) * 20 : 0}deg)`
    if (clock.current) {
      const [now, left] = clock.current.children
      now.textContent = time(t); left.textContent = '-' + time(Math.max(0, dur - t))
    }
    const c = wave.current
    if (!c) return
    const w = c.clientWidth, h = c.clientHeight
    if (c.width !== w) { c.width = w; c.height = h }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, w, h)
    if (!data || !dur) return
    const x = (s: number) => (s / dur) * w
    const tint = getComputedStyle(c).getPropertyValue(i ? '--color-b' : '--color-a')
    if (deck?.loop) { g.fillStyle = '#ffb22455'; g.fillRect(x(deck.loop.a), 0, x(deck.loop.b) - x(deck.loop.a), h) }
    for (let n = 0; n < w; n += 3) {
      const v = Math.max(1, data[Math.floor(n / w * data.length)] * h)
      g.fillStyle = n < x(t) ? tint : '#dfe1db'
      g.fillRect(n, (h - v) / 2, 2, v)
    }
    d.cues.forEach((q, k) => { if (q !== null) { g.fillStyle = '#2bf5a0'; g.fillRect(x(q), 0, 2, h); g.fillText(String(k + 1), x(q) + 4, 10) } })
    g.fillStyle = '#fff'; g.fillRect(x(t), 0, 2, h)
  })

  const angle = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2)
  }
  const cue = (k: number, clear: boolean) => {
    if (clear) edit(i, 'cue', q => (q.cues[k] = null))
    else if (d.cues[k] === null) edit(i, 'cue', q => (q.cues[k] = position()))
    else seek(d.cues[k]!)
  }
  const bpm = asset?.bpm ? (asset.bpm * d.rate).toFixed(1) : null

  return (
    <section className="panel flex min-w-0 flex-col gap-3" data-label={`Deck ${L[i]}`} style={{ '--accent': DECK[i] } as React.CSSProperties}
      onDragOver={e => e.preventDefault()}
      onDrop={async e => { const id = e.dataTransfer.getData('text/asset'); if (!id) return; e.preventDefault(); e.stopPropagation(); const a = await idb.get<Asset>('assets', id); if (a) void loadDeck(i, { asset: a }) }}>
      {/* header: identity, title, tempo */}
      <header className="screen flex h-12 items-center gap-3 px-2">
        <span className="dot grid h-8 w-8 shrink-0 place-items-center rounded-lg text-2xl text-white" style={{ background: DECK[i] }}>{L[i]}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{d.yt?.title ?? asset?.name ?? 'No track'}</p>
          <p className="cap truncate">{d.yt ? 'YouTube stream' : asset ? 'Local file' : 'Drop audio here'}</p>
        </div>
        {bpm && !d.yt && <span className="dot pr-1 text-2xl" data-label="Estimated tempo">{bpm}</span>}
      </header>

      {/* stage: platter and tempo */}
      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1 py-1">
          {d.yt ? <YouTube key={d.yt.ytId} id={d.yt.ytId} onPlayer={setYt} /> : <>
            <div ref={platter} className="platter" data-label={`Deck ${L[i]} platter`}
              onPointerDown={e => { if (!loaded) return; scrub.current = { a: angle(e), t: position() }; e.currentTarget.setPointerCapture(e.pointerId) }}
              onPointerMove={e => {
                const s = scrub.current
                if (!s) return
                const a = angle(e), delta = Math.atan2(Math.sin(a - s.a), Math.cos(a - s.a))
                if (Math.abs(delta) < 0.05) return
                s.a = a; s.t += delta / (Math.PI * 2) * 1.8; seek(s.t)
              }}
              onPointerUp={() => (scrub.current = null)} onPointerCancel={() => (scrub.current = null)}>
              <div className="label"><span className="dot -translate-y-4 text-xs">FQ {L[i]}</span></div>
            </div>
            <div ref={arm} className="arm" />
          </>}
        </div>
        <div className="flex w-12 flex-col items-center gap-1">
          <Fader tall label={mode ? 'Tempo' : 'Song speed'} min={1 - d.range} max={1 + d.range} def={1} value={d.rate}
            text={`${((d.rate - 1) * 100).toFixed(1)}%`} onChange={v => edit(i, 'rate', q => (q.rate = v))} />
          <span className="cap">{d.rate >= 1 ? '+' : ''}{((d.rate - 1) * 100).toFixed(1)}%</span>
        </div>
      </div>

      {/* timeline: waveform between elapsed and remaining */}
      <div>
        {d.yt ? <p className="cap py-3 text-center">Stream: volume, speed, cues and loop. EQ and effects need a local file.</p> :
          <canvas ref={wave} className="block h-10 w-full touch-none rounded-xl bg-well" data-label="Position" role="slider" tabIndex={0} aria-label={`Deck ${L[i]} position`} aria-valuenow={Math.round(position())}
            onPointerDown={e => { const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * (deck?.duration ?? 0)) }}
            onKeyDown={e => { if (e.key === 'ArrowRight') seek(position() + 5); if (e.key === 'ArrowLeft') seek(position() - 5) }} />}
        <div ref={clock} className="cap mt-1 flex justify-between"><span /><span /></div>
      </div>

      {/* transport */}
      <div className="flex items-center gap-2">
        <button className={`key dark !min-h-10 w-16 !text-lg ${playing ? 'on' : ''}`} disabled={!loaded} data-label={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? '❚❚' : '▶'}</button>
        <button className="key !min-h-10 !min-w-10" disabled={!loaded} data-label="Stop" aria-label="Stop" onClick={stop}>■</button>
        {mode > 0 && <div className="ml-1 flex gap-1">
          {d.cues.map((q, k) => <button key={k} disabled={!loaded} className={`key !min-h-10 !px-0 ${q !== null ? 'lit' : ''}`} data-label={q === null ? `Set cue ${k + 1}` : `Cue ${time(q)} (right click clears)`}
            onClick={e => cue(k, e.shiftKey)} onContextMenu={e => { e.preventDefault(); cue(k, true) }}>{k + 1}</button>)}
        </div>}
        <div className="ml-auto"><Knob label="Tone" size={34} min={-12} max={12} def={0} value={d.tone} fmt={v => `${v > 0 ? '+' : ''}${Math.round(v)}`} onChange={v => edit(i, 'tone', q => (q.tone = Math.round(v)))} /></div>
      </div>

      {/* actions: loops and sync */}
      {mode > 0 && <div className="well mt-auto flex flex-wrap items-center gap-1 p-2">
        <span className="cap w-8">Loop</span>
        {(d.yt ? [] : [0.25, 0.5, 1, 2, 4, 8, 16]).map(b => <button key={b} disabled={!loaded} className="key !min-w-7 !px-1" data-label={`Loop ${b < 1 ? '1/' + 1 / b : b} beat`} onClick={() => engine.loopBeats(i, b)}>{b < 1 ? '1/' + 1 / b : b}</button>)}
        <button disabled={!loaded} className={`key !px-2 ${loopIn !== null ? 'lit' : ''}`} data-label="Loop start" onClick={() => setLoopIn(position())}>In</button>
        <button disabled={!loaded || loopIn === null} className="key !px-2" data-label="Loop end" onClick={() => { const b = position(); if (d.yt) setYtLoop([loopIn!, b]); else deck!.setLoop(loopIn!, b); setLoopIn(null) }}>Out</button>
        <button disabled={!(deck?.loop || ytLoop)} className="key !px-2" data-label="Exit loop" onClick={() => { setYtLoop(null); deck?.setLoop() }}>Exit</button>
        <button className="key dark ml-auto" disabled={!deck?.buffer} data-label="Match tempo and beat" onClick={() => engine.beatSync(i)}>Sync</button>
        {mode === 2 && <select className="field" aria-label="Tempo range" data-label="Tempo range" value={d.range} onChange={e => edit(i, 'range', q => { q.range = +e.target.value; q.rate = 1 })}>
          {[...new Set([0.08, 0.16, 0.5, d.range])].map(r => <option key={r} value={r}>±{Math.round(r * 100)}%</option>)}
        </select>}
      </div>}
    </section>
  )
}

/** One labelled row per control, with deck A on the left and B on the right */
function Mixer() {
  const p = useProject(), m = p.mode
  const row = (name: string, render: (i: 0 | 1, d: DeckSet) => React.ReactNode, key = name) =>
    <div key={key} className="grid grid-cols-[1fr_52px_1fr] items-center justify-items-center">
      <div style={{ '--accent': DECK[0] } as React.CSSProperties}>{render(0, p.decks[0])}</div>
      <span className="cap">{name}</span>
      <div style={{ '--accent': DECK[1] } as React.CSSProperties}>{render(1, p.decks[1])}</div>
    </div>
  const eq = (key: 'low' | 'mid' | 'high', name: string) => row(name, (i, d) =>
    <Knob bare label={`${name} ${L[i]}`} size={34} min={-24} max={12} def={0} value={d[key]} fmt={v => `${v > 0 ? '+' : ''}${Math.round(v)}`} onChange={v => edit(i, key, q => (q[key] = Math.abs(v) < 1 ? 0 : v))} />)
  const send = (n: 'reverb' | 'delay', name: string) => row('', (i, d) =>
    <button className={`key !min-h-7 w-14 !px-1 ${d.fx.on[n] ? 'lit' : ''}`} aria-pressed={!!d.fx.on[n]} data-label={`Deck ${L[i]} ${name}`} onClick={() => edit(i, n, q => (q.fx.on[n] = !q.fx.on[n]))}>{name}</button>, n)
  return (
    <div className="panel order-last flex flex-col justify-between gap-2 md:col-span-2 xl:order-none xl:col-span-1">
      {m === 2 && row('Gain', (i, d) => <Knob bare label={`Gain ${L[i]}`} size={30} max={2} def={1} value={d.trim} onChange={v => edit(i, 'trim', q => (q.trim = v))} />)}
      {eq('high', 'Treble')}
      {m > 0 && eq('mid', 'Mid')}
      {eq('low', 'Bass')}
      {m > 0 && row('Filter', (i, d) => <Knob bare label={`Filter ${L[i]}`} size={34} min={-1} max={1} def={0} value={d.filter} fmt={v => (v < 0 ? 'low pass' : v > 0 ? 'high pass' : 'off')} onChange={v => edit(i, 'filter', q => (q.filter = Math.abs(v) < 0.06 ? 0 : v))} />)}
      {send('reverb', 'Space')}
      {send('delay', 'Echo')}
      {row('Volume', (i, d) => <div className="flex items-center gap-1">
        {i === 0 && <Meter id="deck0" />}
        <Fader tall label={`Volume ${L[i]}`} value={d.vol} onChange={v => edit(i, 'vol', q => (q.vol = v))} />
        {i === 1 && <Meter id="deck1" />}
      </div>)}
      <div className="mx-auto flex w-full max-w-sm items-center gap-2">
        <span className="dot text-lg">A</span>
        <Fader className="cross min-w-0 flex-1" label={m ? 'Crossfader' : 'Blend songs'} def={0.5} value={p.cross} onChange={v => store.set(q => (q.cross = v), 'cross')} />
        <span className="dot text-lg">B</span>
      </div>
      <p className="cap text-center">{m ? 'Crossfader' : 'Blend songs'}</p>
    </div>
  )
}

export default function Decks() {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_200px_minmax(0,1fr)]">
      <Deck i={0} />
      <Mixer />
      <Deck i={1} />
    </div>
  )
}
