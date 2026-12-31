import { useEffect, useRef } from 'react'

export type Player = {
  playVideo(): void; pauseVideo(): void; stopVideo(): void; seekTo(s: number, allow: boolean): void
  getCurrentTime(): number; getDuration(): number; setVolume(v: number): void; setPlaybackRate(r: number): void
  getVideoData(): { title: string; author: string }; getPlayerState(): number; destroy(): void
}
let api: Promise<any> | undefined
const loadApi = () => api ??= new Promise((ok, no) => {
  const w = window as any
  if (w.YT?.Player) return ok(w.YT)
  w.onYouTubeIframeAPIReady = () => ok(w.YT)
  const s = document.createElement('script')
  s.src = 'https://www.youtube.com/iframe_api'
  s.onerror = () => { api = undefined; no(new Error('blocked')) }
  document.head.append(s)
})

/** Official IFrame player. Its audio never enters the Web Audio engine. */
export function YouTube({ id, autoplay, onPlayer, onError }: { id: string; autoplay?: boolean; onPlayer?: (p: Player | null) => void; onError?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let player: Player | undefined, dead = false
    loadApi().then(YT => {
      if (dead || !box.current) return
      const el = document.createElement('div')
      box.current.replaceChildren(el)
      player = new YT.Player(el, {
        videoId: id, width: '100%', height: '100%',
        playerVars: { autoplay: autoplay ? 1 : 0, playsinline: 1, rel: 0 },
        events: { onReady: () => !dead && onPlayer?.(player!), onError: () => onError?.() },
      })
    }).catch(() => onError?.())
    return () => { dead = true; onPlayer?.(null); player?.destroy() }
  }, [id])
  return <div ref={box} className="aspect-video w-full min-w-[200px] min-h-[200px] overflow-hidden rounded-lg bg-black [&>iframe]:h-full [&>iframe]:w-full" />
}

export const videoId = (text: string) =>
  /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/.exec(text)?.[1]
