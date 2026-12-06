// Compiles C++ with Clang running as WebAssembly. The toolchain is served as pre-gzipped files
// (see scripts/prepare-clang.mjs); the package's own fetch calls are redirected to them.
import { STDCXX_H } from './header';
import { maxMemoryBytes, stackMb } from './limits';

declare const __CLANG_VERSION__: string;
type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, Uint8Array>>;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

const base = new URL(`${import.meta.env.BASE_URL}clang/${__CLANG_VERSION__}/`, self.location.origin).href;
const realFetch = globalThis.fetch.bind(globalThis);
// Serves the .bin copy gunzipped. The first bytes are checked, so it also works if a server or CDN
// already removed the gzip layer.
async function gunzipped(res: Response, type: string): Promise<Response> {
  const reader = res.body!.getReader();
  const first = await reader.read();
  const gz = !first.done && first.value[0] === 0x1f && first.value[1] === 0x8b;
  const raw = new ReadableStream<Uint8Array>({
    start(c) { if (!first.done) c.enqueue(first.value); },
    async pull(c) { const r = await reader.read(); if (r.done) c.close(); else c.enqueue(r.value); },
    cancel: (why) => reader.cancel(why),
  });
  return new Response(gz ? (raw.pipeThrough(new DecompressionStream('gzip') as never) as ReadableStream) : raw, { headers: { 'content-type': type } });
}

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(base) || url.endsWith('.js')) return realFetch(input, init);
  const res = await realFetch(`${url}.bin`, init);
  if (!res.ok || !res.body) throw new Error(`could not download ${url}.bin (HTTP ${res.status})`);
  return gunzipped(res, url.endsWith('.wasm') ? 'application/wasm' : 'application/x-tar');
};

let clang: Promise<{ runClang: RunClang }> | null = null;
// A failed load is not cached, so the next compile retries the download.
const load = () => (clang ??= import(/* @vite-ignore */ `${base}bundle.js`).catch((err) => { clang = null; throw err; }));

// -flto=thin matters for large global arrays: without LTO, Clang writes zero-filled globals into
// the object file byte by byte (a 38 MiB array took 37 s to build, 95 MiB over 200 s); with it a
// 191 MiB array builds in about the same 5 s as a small program. Thin rather than full LTO:
// full LTO cut the deepest recursion that fits in the browser's stack by about a quarter.
const FLAGS = ['-std=c++20', '-O2', '-flto=thin', '-Wall', '-Wextra', '-DONLINE_JUDGE', '-fno-exceptions', '-I.', '-lc-printscan-long-double'];

self.onmessage = async (e: MessageEvent<{ id: number; source: string; memoryMb: number }>) => {
  const { id, source, memoryMb } = e.data;
  const t0 = performance.now();
  const dec = new TextDecoder();
  let log = '';
  const sink = (b: Uint8Array | null) => { if (b) log += dec.decode(b, { stream: true }); };
  try {
    const { runClang } = await load();
    post({ id, phase: 'compiling' }); // toolchain is ready; the page's compile timeout starts now
    const out = await runClang(
      ['clang++', 'main.cpp', '-o', 'main.wasm', ...FLAGS,
        `-Wl,-z,stack-size=${stackMb(memoryMb) * 1048576}`, `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`],
      { 'main.cpp': source, bits: { 'stdc++.h': STDCXX_H } }, { stdout: sink, stderr: sink });
    const wasm = out['main.wasm'];
    post({ id, ok: true, wasm, log, ms: Math.round(performance.now() - t0) }, [wasm.buffer]);
  } catch (err) {
    const isExit = typeof (err as { code?: unknown })?.code === 'number';
    post({ id, ok: false, log, ms: Math.round(performance.now() - t0), reason: isExit ? null : String((err as Error)?.message ?? err) });
  }
};
