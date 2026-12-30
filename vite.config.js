import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    open: true
  },
  optimizeDeps: {
    exclude: ['jolt-physics']
  },
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          jolt: ['jolt-physics/wasm']
        }
      }
    }
  }
});
