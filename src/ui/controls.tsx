import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { engine, onEngine } from '../audio/engine'

export const COLORS: Record<string, string> = { drum: '#ff4f8b', bass: '#3d9bff', melody: '#29d9c2', synth: '#9b7bff', sample: '#ffb224', rhythm: '#a6e22e', fx: '#e8e8e8' }
export const DECK = ['var(--color-a)', 'var(--color-b)']

/** Segmented control: equal columns, one sliding thumb */
export function Seg<T extends string | number>({ value, options, onChange, className = '' }: { value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void; className?: string }) {
  const i = options.findIndex(o => o.value === value)
  return (
    <div className={`seg ${className}`} style={{ '--n': options.length, '--i': i } as React.CSSProperties}>
      <i aria-hidden />
      {options.map(o => <button key={o.value} aria-pressed={o.value === value} data-label={o.hint ?? o.label} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  )
}

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Re-render when the engine reports a change */
export function useEngine() {
  const v = useRef(0)
  useSyncExternalStore(
    f => onEngine(() => { v.current++; f() }),
    () => v.current,
  )
}
export function useFrame(fn: () => void) {
  const ref = useRef(fn)
  ref.current = fn
  useEffect(() => {
    let id = requestAnimationFrame(function loop() { ref.current(); id = requestAnimationFrame(loop) })
    return () => cancelAnimationFrame(id)
  }, [])
}

type KnobProps = { bare?: boolean; label: string; value: number; min?: number; max?: number; def?: number; size?: number; fmt?: (v: number) => string; onChange: (v: number) => void }
export function Knob({ label, value, min = 0, max = 1, def = min, size = 42, fmt = v => `${Math.round((v - min) / (max - min) * 100)}`, onChange, bare }: KnobProps) {
  const drag = useRef<{ y: number; v: number } | null>(null)
  const clamp = (v: number) => Math.max(min, Math.min(max, v))
  const span = max - min
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="knob" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        data-label={`${label} ${fmt(value)}`} style={{ '--v': (value - min) / span, '--k': size + 'px' } as React.CSSProperties}
        onPointerDown={e => { drag.current = { y: e.clientY, v: value }; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={e => drag.current && onChange(clamp(drag.current.v + (drag.current.y - e.clientY) / 150 * span))}
        onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => onChange(def)}
        onWheel={e => onChange(clamp(value - Math.sign(e.deltaY) * span / 40))}
        onKeyDown={e => {
          const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0
          if (d) { e.preventDefault(); onChange(clamp(value + d * span / 40)) }
        }}><i /></div>
      {!bare && <span className="cap">{label}</span>}
    </div>
  )
}

export function Fader({ label, value, min = 0, max = 1, step = 0.001, def, tall, className = '', text, onChange }:
  { label: string; value: number; min?: number; max?: number; step?: number; def?: number; tall?: boolean; className?: string; text?: string; onChange: (v: number) => void }) {
  return <input type="range" className={`${tall ? 'tall' : ''} ${className}`} aria-label={label} data-label={`${label} ${text ?? Math.round((value - min) / (max - min) * 100)}`}
    min={min} max={max} step={step} value={value} onChange={e => onChange(+e.target.value)}
    onDoubleClick={() => def !== undefined && onChange(def)} />
}

export function Meter({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useFrame(() => {
    const lit = Math.round(Math.min(1, engine.level(id) * 1.4) * 8)
    ref.current?.childNodes.forEach((n, i) => { (n as HTMLElement).style.opacity = i < lit ? '1' : '.16' })
  })
  return <div ref={ref} aria-hidden className="flex flex-col-reverse gap-[2px]">
    {Array.from({ length: 8 }, (_, i) => <span key={i} className={`block h-[5px] w-2 rounded-[1px] ${i > 5 ? 'bg-signal' : 'bg-[#12a86b]'}`} style={{ opacity: .16 }} />)}
  </div>
}

/** Dot-matrix spectrum of the master bus */
export function LedSpectrum() {
  const ref = useRef<HTMLCanvasElement>(null)
  useFrame(() => {
    const c = ref.current
    if (!c) return
    const w = c.clientWidth, h = c.clientHeight, r = devicePixelRatio
    if (c.width !== Math.round(w * r)) { c.width = w * r; c.height = h * r }
    const g = c.getContext('2d')!
    g.setTransform(r, 0, 0, r, 0, 0)
    g.clearRect(0, 0, w, h)
    const cell = 6, cols = Math.floor(w / cell), rows = Math.floor(h / cell)
    const an = engine.mixer?.analyser
    const data = new Uint8Array(an?.frequencyBinCount ?? 512)
    an?.getByteFrequencyData(data)
    for (let x = 0; x < cols; x++) {
      const bin = Math.floor(2 ** (x / cols * 8.2)) + Math.floor(x / 8)
      const lit = Math.round((data[Math.min(bin, data.length - 1)] / 255) ** 1.6 * rows)
      for (let y = 0; y < rows; y++) {
        // a single power-on sweep, then only real audio
        const sweep = !an && !calm() ? Math.max(0, 1 - Math.abs(performance.now() / 14 - x - y) / 6) : 0
        g.fillStyle = y < lit ? (y > rows * 0.75 ? '#ff5248' : '#2bf5a0') : sweep ? `rgba(43,245,160,${sweep})` : '#ffffff12'
        g.fillRect(x * cell + 1, h - (y + 1) * cell + 1, 4, 4)
      }
    }
  })
  return <canvas ref={ref} className="h-full w-full" data-label="Spectrum" />
}

/** Cursor-following name tag. Touch users get it on long press. */
export function CursorLabel() {
  const ref = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  const s = useRef({ x: 0, y: 0, el: null as Element | null, touch: false })
  useEffect(() => {
    let timer = 0
    const show = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.('[data-label]') ?? null
      s.current = { x: e.clientX, y: e.clientY, el, touch: e.pointerType === 'touch' }
      setOn(!!el)
    }
    const move = (e: PointerEvent) => { if (e.pointerType !== 'touch') show(e) }
    const down = (e: PointerEvent) => { if (e.pointerType === 'touch') timer = window.setTimeout(() => show(e), 420) }
    const up = (e: PointerEvent) => { clearTimeout(timer); if (e.pointerType === 'touch') setOn(false) }
    const leave = () => setOn(false)
    addEventListener('pointermove', move); addEventListener('pointerdown', down)
    addEventListener('pointerup', up); addEventListener('pointercancel', up)
    document.documentElement.addEventListener('pointerleave', leave)
    return () => {
      removeEventListener('pointermove', move); removeEventListener('pointerdown', down)
      removeEventListener('pointerup', up); removeEventListener('pointercancel', up)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [])
  useFrame(() => {
    const d = ref.current, c = s.current
    if (!d || !c.el) return
    const text = c.el.getAttribute('data-label') ?? ''
    if (d.textContent !== text) d.textContent = text
    const x = Math.min(c.touch ? c.x - d.offsetWidth / 2 : c.x + 14, innerWidth - d.offsetWidth - 6)
    d.style.transform = `translate(${Math.max(4, x)}px, ${c.touch ? c.y - 52 : c.y + 18}px)`
  })
  return <div ref={ref} aria-hidden className="cursor-label" style={{ opacity: on ? 1 : 0 }} />
}
