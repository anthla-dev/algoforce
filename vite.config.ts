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

// The same security headers public/_headers gives the live site. The dev server leaves out the content security policy,
// because Vite's hot reloading adds inline scripts.
const security = Object.fromEntries(
  readFileSync('public/_headers', 'utf8')
    .split('\n/clang/*')[0]
    .split('\n')
    .map((line) => /^\s+([\w-]+):\s*(.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1], m[2]]),
);

export default defineConfig({
  plugins: [{ ...useNpmDomPurify, enforce: 'pre' }, react()],
  optimizeDeps: { rolldownOptions: { plugins: [useNpmDomPurify] } },
  define: { __CLANG_VERSION__: JSON.stringify(clangVersion) },
  worker: { format: 'es' },
  server: { port: 5173, headers: isolation },
  preview: { headers: security },
  build: { chunkSizeWarningLimit: 8000 },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
