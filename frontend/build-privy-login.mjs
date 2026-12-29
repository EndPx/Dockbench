import { build } from 'vite'

const { DOCKBENCH_AUTH_DIST: outDir, DOCKBENCH_AUTH_REV: revision } = process.env
if (!outDir || !/^[a-f0-9]{7,40}$/.test(revision || '')) {
  throw new Error('Set DOCKBENCH_AUTH_DIST and DOCKBENCH_AUTH_REV for the Privy login build.')
}
const bundle = 'privy-auth-' + revision

await build({
  configFile: false,
  logLevel: 'error',
  build: {
    outDir,
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: 'src/privy-login.jsx',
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
