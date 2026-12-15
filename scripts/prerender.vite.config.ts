import path from 'node:path'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig({
  // public/ is served directly from the source tree by the Bun app; never copy
  // its contents into the SSR build output.
  publicDir: false,
  plugins: [solid({ ssr: true })],
  build: {
    minify: false,
    cssCodeSplit: false,
    ssr: 'scripts/prerender-entry.tsx',
    outDir: 'dist/ssr',
  },
  ssr: { noExternal: true },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '..', 'src'),
    },
  },
})
