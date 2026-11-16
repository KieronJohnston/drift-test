import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Spotify only accepts loopback IPs (not "localhost") as redirect URIs,
// so the dev server always runs at http://127.0.0.1:5173.
export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173 },
})
