import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  assetsInclude: ['**/*.glb'],
  build: { chunkSizeWarningLimit: 1000 }, // three.js + cannon-es are one ~750 kB game bundle
});
