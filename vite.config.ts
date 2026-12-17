import path from 'node:path'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig(({ command }) => ({
  plugins: [solid()],
  // Dev/preview serve `public/` from the source tree. During a build do not
  // copy it into `dist/`: the Bun server resolves these files straight from
  // `public/` at runtime.
  publicDir: command === 'serve' ? 'public' : false,
  build: {
    sourcemap: true,
    minify: 'esbuild',
    cssMinify: 'esbuild',
    // Emit .vite/manifest.json so the prerender step can resolve hashed chunk
    // files for per-route <link rel=modulepreload> injection.
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            if (id.includes('lucide-solid')) return 'vendor-icons'
            if (id.includes('hls.js')) return 'vendor-hls'
            if (id.includes('dompurify')) return 'vendor-sanitize'
          }
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
    hmr: {
      overlay: true,
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
}))
