import { createHash } from 'node:crypto';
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

const STANDARDS = ['c++20', 'c++23'];
const PCH_FLAGS = ['-O2', '-fno-exceptions', '-I.', '-fpch-instantiate-templates', '-Xclang', '-fno-pch-timestamp'];
const header = readFileSync(join('src', 'workers', 'stdc++.h'), 'utf8');
const pchName = (std) => {
  const hash = createHash('sha256').update([version, std, ...PCH_FLAGS, header].join('\0')).digest('hex').slice(0, 16);
  return `stdc++-${std}-${hash}.pch`;
};
const files = Object.fromEntries(STANDARDS.map((std) => [std, pchName(std)]));
const manifestPath = join(out, 'pch.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : null;
const fresh = JSON.stringify(manifest?.files) === JSON.stringify(files)
  && Object.values(files).every((f) => existsSync(join(out, `${f}.bin`)));

function tarFiles(tar) {
  const found = new Map();
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const field = (from, to) => tar.toString('utf8', at + from, at + to).replace(/\0[\s\S]*$/, '');
    const size = parseInt(field(124, 136), 8) || 0;
    const name = [field(345, 500), field(0, 100)].filter(Boolean).join('/');
    if (tar[at + 156] === 0x30 || tar[at + 156] === 0) found.set(`/usr/${name}`, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return found;
}

if (!fresh) {
  const { runClang } = await import('@yowasp/clang');
  const sources = tarFiles(readFileSync(join(pkg, 'gen', 'llvm-resources.tar')));
  const names = new Set();
  for (const std of STANDARDS) {
    const started = Date.now();
    let log = '';
    const sink = (bytes) => { if (bytes) log += Buffer.from(bytes).toString(); };
    let built;
    try {
      built = await runClang(
        ['clang++', '-x', 'c++-header', 'bits/stdc++.h', '-o', 'out.pch', '-MD', '-MF', 'out.d', `-std=${std}`, ...PCH_FLAGS],
        { bits: { 'stdc++.h': header } },
        { stdout: sink, stderr: sink },
      );
    } catch (err) {
      throw new Error(`precompiling bits/stdc++.h for ${std} failed: ${err}\n${log}`);
    }
    const deps = Buffer.from(built['out.d']).toString().replace(/\\\n/g, ' ').split(/\s+/).filter((d) => d.startsWith('/'));
    for (const dep of deps) for (const n of sources.get(dep)?.toString('latin1').match(/\b[A-Z][A-Z0-9_]*\b/g) ?? []) names.add(n);
    const dst = join(out, `${files[std]}.bin`);
    writeFileSync(`${dst}.tmp`, gzipSync(built['out.pch'], { level: 9 }));
    renameSync(`${dst}.tmp`, dst);
    if (statSync(dst).size >= LIMIT) throw new Error(`${dst} is too big for Cloudflare Pages`);
    console.log(`precompiled bits/stdc++.h for ${std} in ${((Date.now() - started) / 1000).toFixed(0)} s`);
  }
  const keep = new Set(Object.values(files).map((f) => `${f}.bin`));
  for (const old of readdirSync(out)) if (/^stdc\+\+-.*\.pch\.bin$/.test(old) && !keep.has(old)) rmSync(join(out, old));
  writeFileSync(manifestPath, JSON.stringify({ files, names: [...names].sort() }));
}
console.log(`clang ${version} ready in ${out}`);
