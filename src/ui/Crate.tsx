import { useEffect, useRef, useState } from 'react'
import { engine, buffers } from '../audio/engine'
import { newBlock, store, idb, uid, type Asset, type Item, type Saved, type YT } from '../state'
import { Seg, time } from './controls'
import { YouTube, videoId } from './youtube'

const changed = () => dispatchEvent(new Event('crate'))
export function useLibrary() {
  const [items, set] = useState<Item[]>([])
  useEffect(() => {
    const load = () => idb.all<Item>('assets').then(a => set(a.sort((x, y) => y.created - x.created)))
    load()
    addEventListener('crate', load)
    return () => removeEventListener('crate', load)
  }, [])
  return items
}

export async function importFiles(files: Iterable<File>, say: (s: string) => void) {
  for (const f of files) {
    try { say(`Decoding ${f.name}`); await engine.importFile(f, f.name); say('') }
    catch { say(`${f.name} can't be decoded by this browser. Try MP3 or WAV.`) }
  }
  changed()
}

export async function loadDeck(i: number, what: { asset: Asset } | { yt: YT }) {
  await engine.boot()
  const buf = 'asset' in what ? await engine.buffer(what.asset.id) : undefined
  engine.decks[i].load(buf)
  store.set(p => {
    const d = p.decks[i]
    d.assetId = 'asset' in what ? what.asset.id : undefined
    d.yt = 'yt' in what ? what.yt : undefined
    d.cues = [null, null, null, null]; d.rate = 1; d.tone = 0
  })
}

export default function Crate({ say }: { say: (s: string) => void }) {
  const [source, setSource] = useState<'local' | 'youtube'>('local')
  return (
    <aside className="panel flex min-h-0 flex-col gap-3">
      <Seg value={source} onChange={setSource} options={[{ value: 'local', label: 'LOCAL', hint: 'Your files' }, { value: 'youtube', label: 'YOUTUBE', hint: 'Discover' }]} />
      {/* both stay mounted so switching never loses a search or a preview */}
      <div className={source === 'local' ? 'contents' : 'hidden'}><Local say={say} /></div>
      <div className={source === 'youtube' ? 'contents' : 'hidden'}><Discover say={say} toLocal={() => setSource('local')} /></div>
    </aside>
  )
}

function Local({ say }: { say: (s: string) => void }) {
  const items = useLibrary().filter(i => i.kind === 'audio') as Asset[]
  const [q, setQ] = useState('')
  const [open, setOpen] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const rename = async (a: Asset, name: string) => {
    if (!name.trim() || name === a.name) return
    await idb.put('assets', { ...a, name: name.trim() })
    store.set(p => p.tracks.forEach(t => { if (t.assetId === a.id) t.name = name.trim() }))
    changed()
  }
  const remove = async (a: Asset) => {
    if (!confirm(`Delete "${a.name}"? Tracks, decks and blocks that use it will go silent, in every saved project.`)) return
    store.set(p => {
      p.tracks = p.tracks.filter(t => t.assetId !== a.id)
      p.decks.forEach(d => { if (d.assetId === a.id) d.assetId = undefined })
      p.blocks.forEach(b => { if (b.assetId === a.id) b.assetId = undefined })
    })
    engine.decks?.forEach(d => { if (d.buffer === buffers.get(a.id)) d.load() })
    buffers.delete(a.id)
    await idb.del('assets', a.id)
    changed()
  }
  return (
    <>
      <button className="key dark" data-label="Import audio" onClick={() => file.current!.click()}>Import music</button>
      <input ref={file} type="file" hidden multiple accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a" onChange={e => { void importFiles([...e.target.files!], say); e.target.value = '' }} />
      <input className="field" placeholder="Search library" aria-label="Search library" value={q} onChange={e => setQ(e.target.value)} />
      <ul className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto">
        {items.filter(a => a.name.toLowerCase().includes(q.toLowerCase())).map(a => (
          <li key={a.id} className="well p-2" draggable onDragStart={e => e.dataTransfer.setData('text/asset', a.id)}>
            <div className="flex items-center gap-2">
              <button className="min-w-0 flex-1 truncate text-left font-semibold" data-label="Options" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? '' : a.id)}>{a.name}</button>
              <span className="cap">{time(a.duration)}</span>
              <button className="key" data-label="Load to deck A" onClick={() => loadDeck(0, { asset: a })}>A</button>
              <button className="key" data-label="Load to deck B" onClick={() => loadDeck(1, { asset: a })}>B</button>
            </div>
            {open === a.id && (
              <div className="mt-2 flex flex-wrap items-center gap-1">
                <input className="field w-full" defaultValue={a.name} aria-label="Rename" data-label="Rename" onBlur={e => rename(a, e.target.value)} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
                <button className="key" data-label="Add as track" onClick={() => { engine.addTrack(a); say(`${a.name} added to tracks`) }}>Track</button>
                <button className="key" data-label="Chop into 16 pads" onClick={async () => {
                  await engine.buffer(a.id)
                  store.set(p => p.blocks.push(newBlock('sample', { assetId: a.id, name: a.name })))
                  say('Sample block added')
                }}>Chop</button>
                <button className="key" data-label="Delete" onClick={() => remove(a)}>Delete</button>
                <span className="cap ml-auto">{a.bpm ? `about ${Math.round(a.bpm)} BPM` : ''}</span>
              </div>
            )}
          </li>
        ))}
        {!items.length && <li className="flex flex-1"><button className="drop flex-1 content-center" data-label="Import audio" onClick={() => file.current!.click()}>
          <span className="dot text-2xl text-ink">DROP</span><span className="text-xs">MP3, WAV, OGG, FLAC or M4A</span></button></li>}
      </ul>
    </>
  )
}

const recentKey = 'freak-recent'
const readRecent = (): string[] => { try { return JSON.parse(localStorage.getItem(recentKey) || '[]') } catch { return [] } }

function Discover({ say, toLocal }: { say: (s: string) => void; toLocal: () => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<YT[] | null>(null)
  const [status, setStatus] = useState<'' | 'loading' | 'nokey' | 'error'>('')
  const [preview, setPreview] = useState<YT | null>(null)
  const [recent, setRecent] = useState(readRecent)
  const saved = useLibrary().filter(i => i.kind === 'yt') as Saved[]

  const search = async (text: string) => {
    const query = text.trim()
    if (!query) return
    const link = videoId(query)
    if (link) { setStatus(''); setPreview({ ytId: link, title: 'Pasted link', channel: 'YouTube', thumb: `https://i.ytimg.com/vi/${link}/mqdefault.jpg`, duration: 0 }); return }
    const list = [query, ...recent.filter(r => r !== query)].slice(0, 6)
    setRecent(list)
    try { localStorage.setItem(recentKey, JSON.stringify(list)) } catch { /* private window */ }
    setStatus('loading')
    try {
      const r = await fetch('/api/youtube?q=' + encodeURIComponent(query))
      const body = await r.json()
      if (body.error === 'no_key') { setStatus('nokey'); setResults(null) }
      else if (!r.ok) throw new Error()
      else { setResults(body.items); setStatus('') }
    } catch { setStatus('error'); setResults(null) }
  }
  const save = async (v: YT) => {
    if (saved.some(s => s.ytId === v.ytId)) return say('Already in your library')
    await idb.put('assets', { ...v, id: uid(), kind: 'yt', name: v.title, created: Date.now() })
    changed(); say('Saved to library')
  }
  const Row = ({ v, onRemove }: { v: YT; onRemove?: () => void }) => (
    <li className={`flex gap-2 rounded-lg p-2 ${preview?.ytId === v.ytId ? 'bg-white' : 'bg-raise'}`}>
      <button className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md bg-black" data-label="Preview" onClick={() => setPreview(v)}>
        <img src={v.thumb} alt="" loading="lazy" className="h-full w-full object-cover" />
        {v.duration > 0 && <span className="dot absolute bottom-0 right-0 bg-black/80 px-1 text-[10px] text-mint">{time(v.duration)}</span>}
      </button>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-xs font-semibold leading-tight" >{decode(v.title)}</p>
        <p className="cap truncate">{decode(v.channel)}</p>
        <div className="mt-1 flex gap-1">
          <button className="key !min-h-6 !px-2 text-xs" data-label="Stream on deck A" onClick={() => { setPreview(null); void loadDeck(0, { yt: v }) }}>A</button>
          <button className="key !min-h-6 !px-2 text-xs" data-label="Stream on deck B" onClick={() => { setPreview(null); void loadDeck(1, { yt: v }) }}>B</button>
          {onRemove ? <button className="key !min-h-6 !px-2 text-xs" data-label="Remove" onClick={onRemove}>✕</button>
            : <button className="key !min-h-6 !px-2 text-xs" data-label="Add to library" onClick={() => save(v)}>＋</button>}
        </div>
      </div>
    </li>
  )
  return (
    <>
      <form onSubmit={e => { e.preventDefault(); void search(q) }} className="flex gap-2">
        <input className="field flex-1" placeholder="Song, artist, or paste a link" aria-label="Search YouTube" value={q} onChange={e => setQ(e.target.value)} />
        <button className="key dark" data-label="Search">Go</button>
      </form>
      {recent.length > 0 && <div className="flex flex-wrap gap-1">{recent.map(r => <button key={r} className="cap rounded-full bg-black/10 px-2 py-0.5" data-label="Search again" onClick={() => { setQ(r); void search(r) }}>{r}</button>)}</div>}
      {preview && (
        <div className="space-y-1">
          <YouTube key={preview.ytId} id={preview.ytId} autoplay onError={() => say("This video won't play here. Try another.")}
            onPlayer={p => { const d = p?.getVideoData(); if (d?.title && preview.title === 'Pasted link') setPreview({ ...preview, title: d.title, channel: d.author }) }} />
          <div className="flex items-center gap-1">
            <span className="cap flex-1">Stream only. To remix it, import your own copy of the file.</span>
            <button className="key text-xs" data-label="Import a local file" onClick={toLocal}>Import</button>
            <button className="key" data-label="Close preview" onClick={() => setPreview(null)}>✕</button>
          </div>
          <ul><Row v={preview} /></ul>
        </div>
      )}
      <ul className="min-h-24 flex-1 space-y-1 overflow-y-auto">
        {status === 'loading' && <li className="screen animate-pulse p-4 text-center">Searching</li>}
        {status === 'nokey' && <li className="p-3 text-sm">Search needs a YouTube API key on the server (see README). Pasting a video link works without one.</li>}
        {status === 'error' && <li className="p-3 text-sm">Search failed. The daily quota may be used up, or you're offline. Pasting a link still works.</li>}
        {status === '' && results?.length === 0 && <li className="cap p-3">No matches.</li>}
        {status === '' && results?.map(v => <Row key={v.ytId} v={v} />)}
        {saved.length > 0 && <li className="cap pt-2 font-bold">Saved</li>}
        {saved.map(s => <Row key={s.id} v={s} onRemove={async () => { await idb.del('assets', s.id); changed() }} />)}
      </ul>
    </>
  )
}
// API text arrives HTML-escaped. React escapes it again safely on render.
const decode = (s: string) => new DOMParser().parseFromString(s, 'text/html').documentElement.textContent ?? ''
