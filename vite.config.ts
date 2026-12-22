import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// http://localhost:5173 must be one of your Hana app's allowed origins (see docs/setup.md "Get a publishable key").
// strictPort: if 5173 is taken, fail rather than silently move to an origin Hana doesn't know.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    // The sample backend (npm run server) verifies identity tokens; the page calls it as /api/….
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
  preview: { port: 5173, strictPort: true },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
} as Parameters<typeof defineConfig>[0]);
