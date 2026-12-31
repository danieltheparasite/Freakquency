import { useEffect, useRef, useState } from 'react'
import { buffers, engine } from '../audio/engine'
import { mp3, renderMix, wav } from '../audio/render'
import { Seg } from './controls'
import { idb, newProject, store, uid, useProject, type Asset, type Project } from '../state'

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

export const save = () => idb.put('projects', store.get())
export async function open(p: Project) {
  engine.panic()
  if (engine.ready) { engine.rewind(); engine.decks.forEach(d => d.load()) }
  store.load(p)
  try { localStorage.setItem('freak-last', p.id) } catch { /* private window */ }
  if (engine.ready) await engine.restore()
}

const toData = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b) })

async function exportProject() {
  const p = store.get()
  const ids = new Set([...p.tracks.map(t => t.assetId), ...p.blocks.map(b => b.assetId), ...p.decks.map(d => d.assetId)].filter(Boolean) as string[])
  const assets = []
  for (const id of ids) {
    const a = await idb.get<Asset>('assets', id)
    if (a) assets.push({ ...a, blob: await toData(a.blob) })
  }
  download(new Blob([JSON.stringify({ freakquency: 1, project: p, assets })], { type: 'application/json' }), p.name + '.freak.json')
}
export async function importProject(file: File) {
  const data = JSON.parse(await file.text())
  if (data.freakquency !== 1 || !Array.isArray(data.project?.blocks)) throw new Error('not a project')
  for (const a of data.assets) if (String(a.blob).startsWith('data:')) await idb.put('assets', { ...a, blob: await (await fetch(a.blob)).blob() })
  const p = { ...data.project, id: uid() }
  await idb.put('projects', p)
  dispatchEvent(new Event('crate'))
  await open(p)
}

export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-label={label} onClose={onClose} onClick={e => e.target === ref.current && ref.current?.close()}>
      <div className="mb-3 flex items-center justify-between"><h2 className="dot text-xl">{label}</h2>
        <button className="key" aria-label="Close" data-label="Close" onClick={() => ref.current?.close()}>✕</button></div>
      {children}
    </dialog>
  )
}

export function Projects({ onClose, say }: { onClose: () => void; say: (s: string) => void }) {
  const p = useProject()
  const [list, setList] = useState<Project[]>([])
  const file = useRef<HTMLInputElement>(null)
  const refresh = () => idb.all<Project>('projects').then(l => setList(l.sort((a, b) => b.updated - a.updated)))
  useEffect(() => { void save().then(refresh) }, [p.id, p.name])
  const create = async (next: Project) => { await save(); await idb.put('projects', next); await open(next) }
  return (
    <Dialog label="Projects" onClose={onClose}>
      <input className="field mb-3 w-full font-bold" aria-label="Project name" data-label="Rename project" value={p.name} onChange={e => store.set(q => (q.name = e.target.value), 'pname')} />
      <div className="mb-3 flex flex-wrap gap-2">
        <button className="key dark" data-label="New project" onClick={() => create(newProject())}>New</button>
        <button className="key" data-label="Duplicate project" onClick={() => create({ ...structuredClone(p), id: uid(), name: p.name + ' copy' })}>Duplicate</button>
        <button className="key" data-label="Save now" onClick={() => void save().then(() => say('Saved'))}>Save</button>
        <button className="key" data-label="Download project file" onClick={() => void exportProject()}>Back up</button>
        <button className="key" data-label="Open project file" onClick={() => file.current!.click()}>Restore</button>
        <input ref={file} hidden type="file" accept=".json" onChange={async e => { const f = e.target.files![0]; e.target.value = ''; try { await importProject(f); refresh() } catch { say("That file isn't a FREAKQUENCY project.") } }} />
      </div>
      <ul className="max-h-64 space-y-1 overflow-y-auto">
        {list.map(x => (
          <li key={x.id} className={`flex items-center gap-2 rounded-lg p-2 ${x.id === p.id ? 'bg-ink text-mint' : 'bg-raise'}`}>
            <button className="min-w-0 flex-1 truncate text-left font-semibold" data-label="Open" onClick={async () => { if (x.id !== p.id) { await save(); await open((await idb.get<Project>('projects', x.id))!) } }}>{x.id === p.id ? p.name : x.name}</button>
            <span className="cap">{new Date(x.updated).toLocaleDateString()}</span>
            <button className="key" disabled={x.id === p.id} data-label="Delete project" aria-label="Delete project" onClick={async () => { if (confirm(`Delete "${x.name}"?`)) { await idb.del('projects', x.id); refresh() } }}>✕</button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

export function Export({ onClose, say }: { onClose: () => void; say: (s: string) => void }) {
  const p = useProject()
  const [format, setFormat] = useState<'wav' | 'mp3'>('wav')
  const [what, setWhat] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await engine.boot(); await engine.restore()
      const out = await renderMix(store.get(), buffers, what || undefined)
      const part = [...p.tracks, ...p.blocks].find(x => x.id === what)?.name
      download(format === 'wav' ? wav(out) : mp3(out), `${p.name}${part ? ' - ' + part : ''}.${format}`)
      say('Exported')
    } catch (e) { console.error(e); say('Export failed. Try a shorter song length.') }
    setBusy(false)
  }
  return (
    <Dialog label="Export" onClose={onClose}>
      <div className="space-y-3">
        <Seg value={format} onChange={setFormat} options={[{ value: 'wav', label: 'WAV' }, { value: 'mp3', label: 'MP3' }]} />
        <select className="field w-full" aria-label="What to export" data-label="What to export" value={what} onChange={e => setWhat(e.target.value)}>
          <option value="">Full mix</option>
          {p.tracks.map(t => <option key={t.id} value={t.id}>Track: {t.name}</option>)}
          {p.blocks.filter(b => b.type !== 'fx').map(b => <option key={b.id} value={b.id}>Block: {b.name}</option>)}
        </select>
        <button className="key dark w-full !min-h-11" disabled={busy} data-label="Render and download" onClick={run}>{busy ? 'Rendering…' : 'Export'}</button>
        <p className="cap">Exports blocks and tracks. To keep deck mixing or live playing, record a take first. YouTube streams are never included.</p>
      </div>
    </Dialog>
  )
}
