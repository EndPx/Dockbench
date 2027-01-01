import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const replayAssetDir = 'assets/dockbench/evidence/'
const replayFiles = ['replay.html', 'mockusdc-receipt.json', 'codex-multi-receipt.json', 'claude-multi-receipt.json']
const replayAssets = new Map(replayFiles.map(name => [
  '/' + replayAssetDir + name,
  new URL('../docs/stellar-judge/' + name, import.meta.url),
]))

function recordedEvidence() {
  return {
    name: 'dockbench-recorded-evidence',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') return next()
        const pathname = request.url?.split('?')[0]
        const file = replayAssets.get(pathname)
        if (!file) return next()
        response.setHeader('Content-Type', pathname.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8')
        response.end(request.method === 'HEAD' ? undefined : readFileSync(file))
      })
    },
    generateBundle() {
      for (const [pathname, file] of replayAssets) {
        this.emitFile({ type: 'asset', fileName: pathname.slice(1), source: readFileSync(file) })
      }
    },
  }
}

const loopback = {
  host: '127.0.0.1',
  port: Number(process.env.DOCKBENCH_VITE_PORT || 4173),
  strictPort: true,
  proxy: {
    '^/(api/|v1(/|$))': { target: 'http://127.0.0.1:' + (process.env.DOCKBENCH_LOCAL_PORT || 8090), changeOrigin: false },
  },
}

export default defineConfig({
  plugins: [recordedEvidence()],
  server: loopback,
  preview: loopback,
})
