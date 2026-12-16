import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:4777', changeOrigin: false } } },
  build: {
    chunkSizeWarningLimit: 1500, sourcemap: false,
    rollupOptions: {
      // The landing page (public/site/index.html) is static; its 3D team is the one compiled entry it loads, at a fixed path.
      input: { main: resolve(__dirname, 'index.html'), studio: resolve(__dirname, 'src/landing/studio.ts') },
      output: { entryFileNames: (c) => (c.name === 'studio' ? 'site/studio.js' : 'assets/[name]-[hash].js') },
    },
  },
});
