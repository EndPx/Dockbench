import { build } from 'vite'

const { DOCKBENCH_CHAT_DIST: outDir, DOCKBENCH_CHAT_REV: revision } = process.env
if (!outDir || !/^[a-f0-9]{7,40}$/.test(revision || '')) {
  throw new Error('Set DOCKBENCH_CHAT_DIST and DOCKBENCH_CHAT_REV.')
}
const bundle = 'stellar-chat-' + revision

await build({
  configFile: false,
  logLevel: 'error',
  build: {
    outDir,
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: 'src/privy-stellar-chat.jsx',
      formats: ['es'],
      fileName: () => bundle + '.js',
    },
    rollupOptions: {
      output: {
        chunkFileNames: bundle + '-[hash].js',
        assetFileNames: bundle + '-[hash][extname]',
      },
    },
  },
})
