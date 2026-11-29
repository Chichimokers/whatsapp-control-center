import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.VITE_API_TARGET ?? 'http://127.0.0.1:3000', changeOrigin: true },
      '/ws': { target: process.env.VITE_API_TARGET ?? 'http://127.0.0.1:3000', ws: true },
    },
  },
  build: { outDir: path.resolve(__dirname, 'dist'), emptyOutDir: true },
})
