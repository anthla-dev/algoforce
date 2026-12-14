import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const clangVersion = JSON.parse(readFileSync('node_modules/@yowasp/clang/package.json', 'utf8')).version;

const npmDomPurify = resolve('node_modules/dompurify/dist/purify.es.mjs');
const useNpmDomPurify = {
  name: 'use-npm-dompurify',
  resolveId(source: string, importer?: string) {
    return source === './dompurify/dompurify.js' && importer?.includes('monaco-editor') ? npmDomPurify : null;
  },
};

const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  plugins: [{ ...useNpmDomPurify, enforce: 'pre' }, react()],
  optimizeDeps: { rolldownOptions: { plugins: [useNpmDomPurify] } },
  define: { __CLANG_VERSION__: JSON.stringify(clangVersion) },
  worker: { format: 'es' },
  server: { port: 5173, headers: isolation },
  preview: { headers: isolation },
  build: { chunkSizeWarningLimit: 8000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
