// Vercel serverless function. The key stays on the server.
const API = 'https://www.googleapis.com/youtube/v3/'

const seconds = iso => {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0)
}

export default async function handler(req, res) {
  const key = process.env.YOUTUBE_API_KEY
  const q = String(req.query.q || '').trim().slice(0, 120)
  if (!key) return res.status(503).json({ error: 'no_key' })
  if (!q) return res.status(400).json({ error: 'empty' })
  try {
    const get = async (path, params) => {
      const r = await fetch(API + path + '?' + new URLSearchParams({ ...params, key }))
      const body = await r.json()
      if (!r.ok) throw new Error(body.error?.errors?.[0]?.reason || 'youtube_error')
      return body
    }
    const found = await get('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: '18', q })
    const ids = found.items.map(i => i.id.videoId).join(',')
    const details = ids ? await get('videos', { part: 'contentDetails', id: ids }) : { items: [] }
    const length = Object.fromEntries(details.items.map(v => [v.id, seconds(v.contentDetails.duration)]))
    res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400')
    res.status(200).json({
      items: found.items.map(i => ({
        ytId: i.id.videoId,
        title: i.snippet.title,
        channel: i.snippet.channelTitle,
        thumb: i.snippet.thumbnails.medium.url,
        duration: length[i.id.videoId] || 0,
      })),
    })
  } catch (e) {
    res.status(502).json({ error: e.message })
  }
}
