import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    // Pre-transform the console module graph during dev startup so the first
    // "Analyze" never waits on on-demand transforms.
    warmup: {
      clientFiles: [
        './src/main.jsx',
        './src/App.jsx',
        './src/Dashboard.jsx',
        './src/ExposureGraph.jsx',
      ],
    },
  },
  preview: {
    port: 4173,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Single production bundle (React + Three.js console): ~1.12 MB minified,
    // ~296 kB gzip, so opening the console never waits on a second chunk.
    chunkSizeWarningLimit: 1200,
  },
});
