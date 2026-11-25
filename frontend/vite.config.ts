import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // FRONTEND_PORT from .env. The backend's CORS_ORIGINS must list http://localhost:<this port>.
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), '');
  const port = Number(env.FRONTEND_PORT || 5173);

  return {
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    // strictPort: if the port is taken, fail instead of moving to one that CORS doesn't allow.
    server: { port, strictPort: true },
    preview: { port, strictPort: true },
    build: {
      rollupOptions: {
        output: {
          // Long-lived vendor chunks, so app changes don't invalidate them.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'react';
            if (id.includes('@radix-ui') || id.includes('@floating-ui')) return 'radix';
            if (id.includes('@tanstack')) return 'query';
            return 'vendor';
          },
        },
      },
    },
    test: {
      environment: 'node',
      include: ['tests/**/*.test.ts'],
    },
  };
});
