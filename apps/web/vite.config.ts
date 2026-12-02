// The workshop build (docs/17): one page with hashed files under `assets/`, served by the engine
// from `apps/web/dist` (docs/18 §7). No source maps or inline scripts: the engine's content
// security policy allows only files from its own origin.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
  },
});
