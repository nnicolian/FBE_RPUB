import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Local development: send the Navigator's /api/* calls straight to the providers (no keys, no relay).
// In production the Worker (worker/index.js) handles /api/*.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api/openalex': { target: 'https://api.openalex.org', changeOrigin: true, rewrite: (p) => p.replace(/^\/api\/openalex/, '') },
      '/api/s2': { target: 'https://api.semanticscholar.org', changeOrigin: true, rewrite: (p) => p.replace(/^\/api\/s2/, '') },
    },
  },
})
