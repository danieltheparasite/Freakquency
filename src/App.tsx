import { useEffect, useRef, useState } from 'react'
import { engine } from './audio/engine'
import { songBars } from './audio/mixer'
import { DRUMS } from './audio/synth'
import { idb, store, useProject, type Project } from './state'
import Blocks from './ui/Blocks'
import Crate, { importFiles } from './ui/Crate'
import { CursorLabel, Fader, LedSpectrum, Seg, useEngine, useFrame } from './ui/controls'
import Decks from './ui/Decks'
import { Export, importProject, open, Projects, save } from './ui/files'
import Fx from './ui/Fx'
import Keys, { hitPad } from './ui/Keys'
import Tracks from './ui/Tracks'

function useKeyboard() {
  useEffect(() => {
    const down = new Map<string, number>()
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && t.matches('input:not([type=range]), textarea, select, [contenteditable=true]')
    const release = () => { down.clear(); engine.panic() }
    const onDown = (e: KeyboardEvent) => {
      if (typing(e.target) || document.querySelector('dialog[open]')) return
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); if (engine.ready) void engine.restore() }
        if (e.code === 'KeyY') { e.preventDefault(); store.redo() }
        if (e.code === 'KeyS') { e.preventDefault(); void save() }
        return
      }
      if (e.altKey || e.repeat) return
      const p = store.get()
      if (e.key === 'Shift') return engine.setSustain(true)
      if (e.code === 'Space') {
        if ((e.target as HTMLElement).matches('button:focus-visible')) return
        e.preventDefault(); void engine.toggle(); return
      }
      const semi = p.keymap[e.code]
      if (semi !== undefined) {
        e.preventDefault()
        const midi = 12 * (p.octave + 1) + semi
        down.set(e.code, midi)
        void engine.noteOn(midi)
      } else if (e.code === 'KeyZ' || e.code === 'KeyX') {
        store.set(q => (q.octave = Math.max(1, Math.min(6, q.octave + (e.code === 'KeyZ' ? -1 : 1)))), '')
      } else if (/^Digit[1-8]$/.test(e.code)) hitPad(DRUMS[+e.code[5] - 1])
    }
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') engine.setSustain(false)
      const midi = down.get(e.code)
      if (midi !== undefined) { down.delete(e.code); engine.noteOff(midi) }
    }
    const hidden = () => document.hidden && release()
    // start audio on the first gesture so restored decks are ready and notes are instant
    const wake = () => void engine.boot()
    addEventListener('pointerdown', wake, { once: true })
    addEventListener('keydown', onDown); addEventListener('keyup', onUp)
    addEventListener('blur', release); document.addEventListener('visibilitychange', hidden)
    return () => {
      removeEventListener('keydown', onDown); removeEventListener('keyup', onUp)
      removeEventListener('blur', release); document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
}

/** Restore the last project, then autosave every change */
function usePersistence() {
  useEffect(() => {
    let timer = 0, stop = () => {}
    void (async () => {
      let id: string | null = null
      try { id = localStorage.getItem('freak-last') } catch { /* private window */ }
      const p = id ? await idb.get<Project>('projects', id) : undefined
      if (p) await open(p)
      else try { localStorage.setItem('freak-last', store.get().id) } catch { /* private window */ }
      stop = store.subscribe(() => { clearTimeout(timer); timer = window.setTimeout(() => void save(), 700) })
    })()
    const flush = () => void save()
    addEventListener('pagehide', flush)
    return () => { stop(); removeEventListener('pagehide', flush) }
  }, [])
}

function Position() {
  const ref = useRef<HTMLSpanElement>(null)
  useFrame(() => {
    const beats = (engine.ready ? engine.position() : 0) * store.get().bpm / 60
    if (ref.current) ref.current.textContent = `${Math.floor(beats / 4) + 1}.${Math.floor(beats % 4) + 1}`
  })
  return <span ref={ref} />
}

export default function App() {
  const p = useProject()
  useEngine()
  useKeyboard()
  usePersistence()
  const [tab, setTab] = useState<'keys' | 'blocks' | 'tracks' | 'fx'>('keys')
  const [dialog, setDialog] = useState<'' | 'projects' | 'export'>('')
  const [toast, setToast] = useState('')
  const timer = useRef(0)
  const say = (s: string) => { setToast(s); clearTimeout(timer.current); if (s) timer.current = window.setTimeout(() => setToast(''), 4000) }

  const record = async (kind: 'master' | 'mic') => {
    try {
      if (engine.recording) { const a = await engine.stopRecord(); dispatchEvent(new Event('crate')); if (a) { say(`${a.name} saved to Tracks`); setTab('tracks') } }
      else await engine.record(kind)
    } catch { say(kind === 'mic' ? 'Microphone is blocked. Allow it in the address bar, then try again.' : 'Recording could not start.') }
  }
  const bpm = (v: number) => store.set(q => (q.bpm = Math.max(50, Math.min(220, v))), 'bpm')
  const tabs = [{ value: 'keys', label: 'Keys' }, { value: 'blocks', label: p.mode ? 'Blocks' : 'Beats' }, { value: 'tracks', label: p.mode ? 'Tracks' : 'Takes' }, { value: 'fx', label: 'Effects' }] as const

  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-4 p-3 sm:p-4"
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault()
        const files = [...e.dataTransfer.files]
        const project = files.find(f => f.name.endsWith('.json'))
        if (project) void importProject(project).catch(() => say("That file isn't a FREAKQUENCY project."))
        else if (files.length) void importFiles(files, say)
      }}>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 px-1">
        <h1 className="dot text-2xl leading-none sm:text-4xl">FREAKQUENCY</h1>
        <Seg value={p.mode} onChange={v => store.set(q => (q.mode = v), '')} options={[{ value: 0, label: 'PLAY', hint: 'Simple' }, { value: 1, label: 'CREATE', hint: 'More tools' }, { value: 2, label: 'PRO', hint: 'Everything' }]} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className="key" data-label="Undo" aria-label="Undo" onClick={() => { store.undo(); if (engine.ready) void engine.restore() }}>↶</button>
          <button className="key" data-label="Redo" aria-label="Redo" onClick={() => { store.redo(); if (engine.ready) void engine.restore() }}>↷</button>
          <button className="key max-w-48" data-label="Projects" onClick={() => setDialog('projects')}><span className="truncate">{p.name}</span></button>
          <button className="key dark" data-label="Export" onClick={() => setDialog('export')}>Export</button>
        </div>
      </header>

      <div className="panel flex flex-wrap items-center gap-x-4 gap-y-3 !p-3">
        {/* transport */}
        <div className="flex gap-2">
          <button className={`key dark !min-h-12 w-20 flex-col !gap-0 !text-lg ${engine.playing ? 'on' : ''}`} data-label={engine.playing ? 'Pause (space)' : 'Play (space)'} aria-label={engine.playing ? 'Pause' : 'Play'} onClick={() => void engine.toggle()}>{engine.playing ? '❚❚' : '▶'}<span className="kbd">space</span></button>
          <button className="key !min-h-12 !min-w-11" data-label="Back to start" aria-label="Back to start" onClick={() => engine.rewind()}>⏮</button>
          <button className={`key !min-h-12 ${engine.recording === 'master' ? 'on animate-pulse' : ''}`} disabled={engine.recording === 'mic'} data-label={engine.recording ? 'Stop recording' : 'Record everything you hear'} onClick={() => record('master')}><span className="h-2.5 w-2.5 rounded-full bg-signal [.on_&]:bg-white" /> Rec</button>
          <button className={`key !min-h-12 ${engine.recording === 'mic' ? 'on animate-pulse' : ''}`} disabled={engine.recording === 'master'} data-label="Record microphone" onClick={() => record('mic')}>Mic</button>
        </div>

        {/* one display: position, spectrum, tempo */}
        <div className="screen order-last flex h-14 w-full min-w-0 items-center gap-3 px-3 lg:order-none lg:w-auto lg:flex-1">
          <div className="w-16 shrink-0" data-label={`Bar and beat, ${songBars(p)} bars long`}><p className="dot text-2xl"><Position /></p><p className="cap">bar . beat</p></div>
          <div className="h-12 min-w-0 flex-1"><LedSpectrum /></div>
          <div className="flex shrink-0 items-center gap-1">
            <button className="px-1.5 text-lg text-white/60 hover:text-white" aria-label="Slower" data-label="Slower" onClick={() => bpm(p.bpm - 2)}>−</button>
            <label className="text-center"><input className="dot w-16 bg-transparent text-center text-2xl [appearance:textfield] [&::-webkit-inner-spin-button]:hidden" type="number" aria-label="Tempo" data-label={p.mode ? 'BPM' : 'Song speed'} value={p.bpm} onChange={e => store.set(q => (q.bpm = +e.target.value || q.bpm), 'bpm')} onBlur={() => bpm(store.get().bpm)} /><span className="cap block">{p.mode ? 'BPM' : 'speed'}</span></label>
            <button className="px-1.5 text-lg text-white/60 hover:text-white" aria-label="Faster" data-label="Faster" onClick={() => bpm(p.bpm + 2)}>＋</button>
          </div>
        </div>

        {/* output */}
        <label className="flex flex-col items-center"><Fader className="w-28" label="Master volume" value={p.master.vol} onChange={v => store.set(q => (q.master.vol = v), 'mvol')} /><span className="cap">Volume</span></label>
        {p.mode === 2 && <label className="flex flex-col items-center"><Fader className="w-20" label="Swing" value={p.swing} onChange={v => store.set(q => (q.swing = v), 'swing')} /><span className="cap">Swing</span></label>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="order-last lg:order-none lg:sticky lg:top-4 lg:h-[calc(100vh-32px)] lg:self-start [&>aside]:h-full [&>aside]:max-h-[80vh] lg:[&>aside]:max-h-none"><Crate say={say} /></div>
        <main className="flex min-w-0 flex-col gap-4">
          <Decks />
          <div className="panel space-y-4">
            <nav><Seg className="w-full sm:w-fit" value={tab} options={[...tabs]} onChange={setTab} /></nav>
            {tab === 'keys' && <Keys />}
            {tab === 'blocks' && <Blocks />}
            {tab === 'tracks' && <Tracks />}
            {tab === 'fx' && <Fx />}
          </div>
        </main>
      </div>

      {dialog === 'projects' && <Projects say={say} onClose={() => setDialog('')} />}
      {dialog === 'export' && <Export say={say} onClose={() => setDialog('')} />}
      <div role="status" className={`screen fixed bottom-3 left-1/2 z-40 max-w-[92vw] -translate-x-1/2 px-4 py-2 transition-opacity ${toast ? '' : 'pointer-events-none opacity-0'}`}>{toast}</div>
      <CursorLabel />
    </div>
  )
}
