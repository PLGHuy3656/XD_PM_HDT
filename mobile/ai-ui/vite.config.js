import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API_PROXY_TARGET =
  process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:58000'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 54005,
    strictPort: true,
    proxy: {
      '/api': {
        target: API_PROXY_TARGET,
        changeOrigin: true,
        timeout: 180000,
        proxyTimeout: 180000,
      },
      '/health': {
        target: API_PROXY_TARGET,
        changeOrigin: true,
        timeout: 30000,
      },
    },
  },
})
