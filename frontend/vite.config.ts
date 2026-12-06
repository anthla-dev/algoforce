import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const clangVersion = JSON.parse(readFileSync('node_modules/@yowasp/clang/package.json', 'utf8')).version;

export default defineConfig({
  plugins: [react()],
  define: { __CLANG_VERSION__: JSON.stringify(clangVersion) },
  worker: { format: 'es' },
  server: { port: 5173 },
  build: { chunkSizeWarningLimit: 8000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
