import { defineConfig } from 'vite'

const loopback = {
  host: '127.0.0.1',
  port: Number(process.env.DOCKBENCH_VITE_PORT || 4173),
  strictPort: true,
  proxy: {
    '^/(api/|v1(/|$))': { target: 'http://127.0.0.1:' + (process.env.DOCKBENCH_LOCAL_PORT || 8090), changeOrigin: false },
  },
}

export default defineConfig({
  server: loopback,
  preview: loopback,
})
