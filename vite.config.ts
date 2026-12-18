import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  plugins: [preact()],
  assetsInclude: ['**/*.glb'],
  build: { chunkSizeWarningLimit: 1000 }, // three.js + cannon-es are one ~750 kB game bundle
  // Cloudflare Pages sets CF_PAGES_BRANCH at build: exposing it lets preview builds (any branch but
  // main) show the dev tuning tools (src/game/tune.ts)
  envPrefix: ['VITE_', 'CF_PAGES_BRANCH'],
});
