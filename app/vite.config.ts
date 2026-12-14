import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { loadEnv, type Connect, type Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig } from 'vitest/config'

type Handler = (r: Request) => Promise<Response>

/** Serves api/expert.ts locally with the same Web Request/Response contract as the hosted function. */
function expertApi(load: () => Promise<{ GET: Handler; POST: Handler }>): Connect.NextHandleFunction {
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const mod = await load()
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const request = new Request('http://localhost/api/expert', { method: req.method, headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined })
      const r = await (req.method === 'POST' ? mod.POST : mod.GET)(request)
      res.statusCode = r.status
      r.headers.forEach((v, k) => res.setHeader(k, v))
      if (r.body) for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) res.write(chunk)
      res.end()
    } catch (e) {
      res.statusCode = 500
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: String(e) }))
    }
  }
}

function expertApiPlugin(): Plugin {
  return {
    name: 'expert-api',
    configureServer(server) {
      server.middlewares.use('/api/expert', expertApi(() => server.ssrLoadModule('/api/expert.ts') as never))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/expert', expertApi(() => import('./api/expert.ts') as never))
    },
  }
}

export default defineConfig(({ mode }) => {
  const offline = mode === 'offline'
  for (const [k, v] of Object.entries(loadEnv(mode, process.cwd(), 'EXPERT_'))) process.env[k] ??= v
  return {
    plugins: [react(), tailwindcss(), expertApiPlugin(), ...(offline ? [viteSingleFile({ removeViteModuleLoader: true })] : [])],
    base: './',
    build: offline ? { outDir: 'dist-offline', assetsInlineLimit: () => true, chunkSizeWarningLimit: 10_000 } : { chunkSizeWarningLimit: 2_500 },
    server: { host: '127.0.0.1', port: 5180 },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
    },
  }
})
