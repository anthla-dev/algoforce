// Copies the Clang/LLD WebAssembly toolchain into public/clang/<version>/ as gzip files.
// Cloudflare Pages rejects any single file over 25 MiB *uncompressed*, and llvm.core.wasm
// is ~74 MB raw, so the files are stored pre-gzipped (as .bin) and unpacked in the browser.
import { gzipSync } from 'node:zlib';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pkg = join('node_modules', '@yowasp', 'clang');
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
const root = join('public', 'clang');
const out = join(root, version);
const LIMIT = 25 * 1024 * 1024;

// Drop toolchains left over from older package versions so they aren't deployed too.
if (existsSync(root)) {
  for (const old of readdirSync(root)) if (old !== version) rmSync(join(root, old), { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });
copyFileSync(join(pkg, 'gen', 'bundle.js'), join(out, 'bundle.js'));
for (const f of ['llvm.core.wasm', 'llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm', 'llvm-resources.tar']) {
  const dst = join(out, `${f}.bin`);  // not .gz: some servers add Content-Encoding to *.gz
  if (!existsSync(dst)) {
    // Write to a temporary name first, so an interrupted run never leaves a truncated file
    // that a later build would reuse and deploy.
    const tmp = `${dst}.tmp`;
    writeFileSync(tmp, gzipSync(readFileSync(join(pkg, 'gen', f)), { level: 9 }));
    renameSync(tmp, dst);
  }
  const size = statSync(dst).size;
  if (size >= LIMIT) throw new Error(`${dst} is ${(size / 2 ** 20).toFixed(1)} MiB; Cloudflare Pages allows < 25 MiB per file`);
}
console.log(`clang ${version} ready in ${out}`);
