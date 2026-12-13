import { gzipSync } from 'node:zlib';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pkg = join('node_modules', '@yowasp', 'clang');
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version;
const root = join('public', 'clang');
const out = join(root, version);
const LIMIT = 25 * 1024 * 1024;

if (existsSync(root)) {
  for (const old of readdirSync(root)) if (old !== version) rmSync(join(root, old), { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });
copyFileSync(join(pkg, 'gen', 'bundle.js'), join(out, 'bundle.js'));
for (const f of ['llvm.core.wasm', 'llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm', 'llvm-resources.tar']) {
  const dst = join(out, `${f}.bin`);
  if (!existsSync(dst)) {
    const tmp = `${dst}.tmp`;
    writeFileSync(tmp, gzipSync(readFileSync(join(pkg, 'gen', f)), { level: 9 }));
    renameSync(tmp, dst);
  }
  const size = statSync(dst).size;
  if (size >= LIMIT) throw new Error(`${dst} is ${(size / 2 ** 20).toFixed(1)} MiB; Cloudflare Pages allows < 25 MiB per file`);
}
console.log(`clang ${version} ready in ${out}`);
