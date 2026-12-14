import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const clangVersion = JSON.parse(readFileSync('node_modules/@yowasp/clang/package.json', 'utf8')).version;
const pchManifest = join('public', 'clang', clangVersion, 'pch.json');
const pch = existsSync(pchManifest) ? JSON.parse(readFileSync(pchManifest, 'utf8')) : { files: {}, names: [] };

const npmDomPurify = resolve('node_modules/dompurify/dist/purify.es.mjs');
const useNpmDomPurify = {
  name: 'use-npm-dompurify',
  resolveId(source: string, importer?: string) {
    return source === './dompurify/dompurify.js' && importer?.includes('monaco-editor') ? npmDomPurify : null;
  },
};

const UNUSED_MONACO = /monaco-editor\/esm\/(?:external\/monaco-lsp-client\/|vs\/languages\/features\/|vs\/languages\/definitions\/(?!cpp\/)[^/]+\/register\.js)/;
const dropUnusedMonaco = {
  name: 'drop-unused-monaco',
  load: (id: string) => (UNUSED_MONACO.test(id.replace(/\\/g, '/')) ? 'export {};' : null),
};

const isolation = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

const security = Object.fromEntries(
  readFileSync('public/_headers', 'utf8')
    .split('\n/clang/*')[0]
    .split('\n')
    .map((line) => /^\s+([\w-]+):\s*(.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1], m[2]]),
);

export default defineConfig({
  plugins: [{ ...useNpmDomPurify, enforce: 'pre' }, { ...dropUnusedMonaco, enforce: 'pre' }, react()],
  optimizeDeps: { rolldownOptions: { plugins: [useNpmDomPurify, dropUnusedMonaco] } },
  define: { __CLANG_VERSION__: JSON.stringify(clangVersion), __PCH__: JSON.stringify(pch) },
  worker: { format: 'es' },
  server: { port: 5173, headers: isolation },
  preview: { headers: security },
  build: { chunkSizeWarningLimit: 8000 },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'] },
});
