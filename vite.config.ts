import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import type { Plugin } from 'vite'
import { buildServiceWorkerSource, selectPrecacheAssets } from './src/pwa/precache'

function precacheServiceWorker(): Plugin {
  return {
    name: 'psw-precache-sw',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const assets = selectPrecacheAssets(bundle as never)
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(assets),
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), precacheServiceWorker()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
})
