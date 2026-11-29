import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          physics: ['cannon-es'],
          ionic: ['@ionic/react', 'ionicons'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['.project/tests/**/*.test.ts', '.project/tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/engine/combatMath.ts', 'src/engine/gameState.ts'],
    },
  },
});
