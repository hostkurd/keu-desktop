import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In the browser (npm run dev) /api is sent to a local KEU API, so there is no
// CORS to set up; the Tauri app calls the server directly (see src/lib/api.ts).
const apiProxy = process.env.KEU_API_PROXY ?? 'http://127.0.0.1:8099';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: {
      '/api': { target: apiProxy, changeOrigin: true },
      // The White background files (src/ui/photoTools.ts); the Tauri app downloads them itself.
      '/tools': { target: 'https://cdn.keu92.org', changeOrigin: true },
    },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
  },
});
