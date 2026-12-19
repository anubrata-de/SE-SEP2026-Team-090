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
      // AG Grid's chunk is about 1 MB (280 KB gzipped) and loads only on admin pages, so it's allowed to be large.
      chunkSizeWarningLimit: 1024,
      rollupOptions: {
        output: {
          // Long-lived vendor chunks, so app changes don't invalidate them.
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            // Only the packages themselves: an unanchored match also caught @floating-ui/react-dom, which
            // put it in 'react' while its dependencies went to 'radix'. The two chunks then imported each
            // other, and the production build crashed on load ("Cannot access ... before initialization").
            if (/node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'react';
            if (id.includes('@radix-ui') || id.includes('@floating-ui')) return 'radix';
            if (/node_modules[\\/]ag-grid-(community|react)[\\/]/.test(id)) return 'grid'; // AG Grid: admin pages only
            if (id.includes('@tanstack')) return 'query';
            return 'vendor';
          },
        },
      },
    },
    test: {
      // Fixed values, so tests never depend on a developer's .env. Pages run against the in-browser mock API.
      env: {
        VITE_USE_MOCKS: 'true',
        VITE_DEV_SIGN_IN: 'false',
        VITE_API_BASE_URL: 'http://api.test/api/v1',
        VITE_GOOGLE_CLIENT_ID: '',
      },
      // .test.ts files run in Node; .test.tsx files render React in jsdom.
      projects: [
        { extends: true, test: { name: 'unit', environment: 'node', include: ['tests/**/*.test.ts'] } },
        {
          extends: true,
          test: {
            name: 'dom',
            environment: 'jsdom',
            include: ['tests/**/*.test.tsx'],
            setupFiles: ['tests/setup/dom.ts'],
          },
        },
      ],
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,tsx}'],
        // Type declarations only: no code to run.
        exclude: ['src/**/*.d.ts'],
        reporter: ['text', 'text-summary', 'json-summary', 'lcovonly'],
        // A coverage run fails if a change drops below these.
        thresholds: { statements: 99, branches: 94, functions: 98, lines: 99 },
      },
    },
  };
});
