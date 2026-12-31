import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

// Serves the Vercel function locally
function serve(server: { middlewares: { use: Function } }) {
  server.middlewares.use('/api/youtube', async (req: import('http').IncomingMessage, res: import('http').ServerResponse) => {
    const { default: handler } = await import('./api/youtube.js' as string)
    const query = Object.fromEntries(new URL(req.url ?? '', 'http://x').searchParams)
    const out = Object.assign(res, {
      status(code: number) { res.statusCode = code; return out },
      json(body: unknown) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)) },
    })
    await handler({ query }, out)
  })
}

export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), 'YOUTUBE_'))
  return {
    plugins: [react(), tailwind(), {
      name: 'local-api',
      configurePreviewServer(server) { serve(server) },
      configureServer(server) { serve(server) },
    }],
  }
})
