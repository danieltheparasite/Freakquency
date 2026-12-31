import { useSyncExternalStore } from 'react'
import { noFx, type FxState } from './audio/fx'
import type { DrumName, Patch } from './audio/synth'

export type BlockType = 'drum' | 'bass' | 'melody' | 'synth' | 'sample' | 'rhythm' | 'fx'
export type Block = {
  id: string; type: BlockType; name: string; on: boolean; solo: boolean; vol: number; pan: number; route: string; fx: FxState
  voice: DrumName; inst: string; assetId?: string; steps: number[][]; root: number; hits: number; rotate: number
}
export type Track = {
  id: string; name: string; assetId: string; start: number; in: number; out: number; loop: boolean; length: number
  vol: number; pan: number; mute: boolean; solo: boolean; fx: FxState
}
export type YT = { ytId: string; title: string; channel: string; thumb: string; duration: number }
export type DeckSet = {
  assetId?: string; yt?: YT; vol: number; trim: number; low: number; mid: number; high: number; filter: number
  rate: number; range: number; tone: number; cues: (number | null)[]; fx: FxState
}
export type Project = {
  id: string; name: string; updated: number; mode: 0 | 1 | 2; bpm: number; swing: number; bars: number
  inst: string; octave: number; keymap: Record<string, number>; patches: Record<string, Partial<Patch>>
  blocks: Block[]; tracks: Track[]; decks: DeckSet[]; cross: number
  master: { vol: number; low: number; high: number; fx: FxState }
  live: { vol: number; fx: FxState }
}

export const uid = () => crypto.randomUUID().slice(0, 8)
export const KEYMAP: Record<string, number> = Object.fromEntries('AWSEDFTGYHUJK'.split('').map((k, i) => ['Key' + k, i]))

const steps = (n: number, at: Record<number, number[]> = {}) => Array.from({ length: n }, (_, i) => at[i] ?? [])
const NAMES: Record<BlockType, string> = { drum: 'Drum', bass: 'Bass', melody: 'Melody', synth: 'Synth', sample: 'Sample', rhythm: 'Rhythm', fx: 'Effect' }

export function newBlock(type: BlockType, extra: Partial<Block> = {}): Block {
  const fx = noFx()
  if (type === 'fx') fx.on.delay = true
  return {
    id: uid(), type, name: NAMES[type], on: true, solo: false, vol: 0.8, pan: 0, route: 'master', fx,
    voice: type === 'rhythm' ? 'rim' : 'kick', inst: type === 'bass' ? 'bass' : type === 'synth' ? 'pad' : 'pluck',
    root: type === 'bass' ? 36 : 60, hits: 5, rotate: 0, steps: steps(16), ...extra,
  }
}
export const deck = (): DeckSet => ({ vol: 0.85, trim: 1, low: 0, mid: 0, high: 0, filter: 0, rate: 1, range: 0.08, tone: 0, cues: [null, null, null, null], fx: noFx() })

export function newProject(name = 'Untitled noise'): Project {
  const hit = (...at: number[]) => steps(16, Object.fromEntries(at.map(i => [i, [1]])))
  return {
    id: uid(), name, updated: Date.now(), mode: 0, bpm: 110, swing: 0, bars: 4, inst: 'grand', octave: 4, keymap: { ...KEYMAP }, patches: {},
    blocks: [
      newBlock('drum', { name: 'Kick', voice: 'kick', steps: hit(0, 4, 8, 12) }),
      newBlock('drum', { name: 'Snare', voice: 'snare', steps: hit(4, 12) }),
      newBlock('drum', { name: 'Hat', voice: 'hat', vol: 0.6, steps: hit(2, 6, 10, 14) }),
      newBlock('bass', { steps: steps(16, { 0: [36], 3: [36], 6: [39], 10: [43], 14: [41] }) }),
    ],
    tracks: [], decks: [deck(), deck()], cross: 0.5,
    master: { vol: 0.85, low: 0, high: 0, fx: noFx() }, live: { vol: 0.85, fx: noFx() },
  }
}

// ---- store with undo/redo ----
let state = newProject()
const past: Project[] = [], future: Project[] = []
const subs = new Set<() => void>()
let lastTag = '', lastTime = 0
const emit = () => subs.forEach(f => f())

export const store = {
  get: () => state,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  /** Same tag within 600ms merges into one undo step. tag '' is not undoable. */
  set(fn: (p: Project) => void, tag: string = uid()) {
    const next = structuredClone(state)
    fn(next)
    const now = Date.now()
    if (tag && !(tag === lastTag && now - lastTime < 600)) { past.push(state); if (past.length > 80) past.shift(); future.length = 0 }
    lastTag = tag; lastTime = now
    next.updated = now
    state = next
    emit()
  },
  load(p: Project) { state = p; past.length = future.length = 0; emit() },
  undo() { const p = past.pop(); if (p) { future.push(state); state = { ...p, mode: state.mode }; lastTag = ''; emit() } },
  redo() { const p = future.pop(); if (p) { past.push(state); state = { ...p, mode: state.mode }; lastTag = ''; emit() } },
}
export const useProject = () => useSyncExternalStore(store.subscribe, store.get)

// ---- IndexedDB ----
export type Asset = { id: string; name: string; created: number; kind: 'audio'; blob: Blob; duration: number; bpm: number; beat: number }
export type Saved = { id: string; name: string; created: number; kind: 'yt' } & YT
export type Item = Asset | Saved

let dbp: Promise<IDBDatabase> | undefined
const db = () => dbp ??= new Promise((ok, no) => {
  const r = indexedDB.open('freakquency', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('projects', { keyPath: 'id' }); r.result.createObjectStore('assets', { keyPath: 'id' }) }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
async function run<T>(name: 'projects' | 'assets', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await db()).transaction(name, mode)
  const req = fn(tx.objectStore(name))
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req.result as T)
    tx.onerror = tx.onabort = () => no(tx.error)
  })
}
export const idb = {
  all: <T>(s: 'projects' | 'assets') => run<T[]>(s, 'readonly', o => o.getAll()),
  get: <T>(s: 'projects' | 'assets', id: string) => run<T | undefined>(s, 'readonly', o => o.get(id)),
  put: (s: 'projects' | 'assets', v: object) => run(s, 'readwrite', o => o.put(v)),
  del: (s: 'projects' | 'assets', id: string) => run(s, 'readwrite', o => o.delete(id)),
}
