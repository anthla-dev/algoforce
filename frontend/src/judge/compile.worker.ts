// Compiles C++ with Clang running as WebAssembly. The toolchain is served as pre-gzipped files
// (see scripts/prepare-clang.mjs); the package's own fetch calls are redirected to them.
import { clangArgs } from './flags';
import { STDCXX_H } from './header';
import { addStackCheck } from './stackcheck';

declare const __CLANG_VERSION__: string;
type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, Uint8Array>>;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

const base = new URL(`${import.meta.env.BASE_URL}clang/${__CLANG_VERSION__}/`, self.location.origin).href;
const realFetch = globalThis.fetch.bind(globalThis);
// Serves the .bin copy gunzipped. The first bytes are checked, so it also works if a server or CDN
// already removed the gzip layer.
async function gunzipped(res: Response, headers: Record<string, string>): Promise<Response> {
  const reader = res.body!.getReader();
  const first = await reader.read();
  const gz = !first.done && first.value[0] === 0x1f && first.value[1] === 0x8b;
  const raw = new ReadableStream<Uint8Array>({
    start(c) { if (!first.done) c.enqueue(first.value); },
    async pull(c) { const r = await reader.read(); if (r.done) c.close(); else c.enqueue(r.value); },
    cancel: (why) => reader.cancel(why),
  });
  return new Response(gz ? (raw.pipeThrough(new DecompressionStream('gzip') as never) as ReadableStream) : raw, { headers });
}

// A restarted compile worker (after a cancel, a timeout or a crash) would otherwise unpack and
// compile the 74 MB compiler again, about 1.5 s. The page keeps the compiled WebAssembly.Modules
// and the unpacked resources from the first worker and hands them to each new one.
const modules = new Map<string, WebAssembly.Module>();
let resources: ArrayBuffer | null = null;
// The toolchain re-wraps every response in a new Response (to report download progress) but
// copies its headers, so responses are tagged with a header rather than by object identity.
const TAG = 'x-cfide-url';
const wasmHeaders = (url: string) => ({ 'content-type': 'application/wasm', [TAG]: url });
const tarHeaders = { 'content-type': 'application/x-tar' };

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(base) || url.endsWith('.js')) return realFetch(input, init);
  // compileStreaming below returns the cached module for this placeholder.
  if (modules.has(url)) return new Response(new Uint8Array(0), { headers: wasmHeaders(url) });
  if (url.endsWith('.tar') && resources) return new Response(resources.slice(0), { headers: tarHeaders });
  const res = await realFetch(`${url}.bin`, init);
  if (!res.ok || !res.body) throw new Error(`could not download ${url}.bin (HTTP ${res.status})`);
  if (url.endsWith('.tar')) {
    const bytes = await (await gunzipped(res, tarHeaders)).arrayBuffer();
    resources = bytes;
    post({ type: 'resources', bytes: bytes.slice(0) });
    return new Response(bytes.slice(0), { headers: tarHeaders });
  }
  return gunzipped(res, wasmHeaders(url));
};

const realCompileStreaming = WebAssembly.compileStreaming.bind(WebAssembly);
WebAssembly.compileStreaming = async (source: Response | PromiseLike<Response>) => {
  const res = await source;
  const url = res.headers.get(TAG);
  const cached = url ? modules.get(url) : undefined;
  if (cached) return cached;
  const module = await realCompileStreaming(res);
  if (url) {
    modules.set(url, module);
    post({ type: 'module', url, module });
  }
  return module;
};

let clang: Promise<{ runClang: RunClang }> | null = null;
// A failed load is not cached, so the next compile retries the download.
const load = () => (clang ??= import(/* @vite-ignore */ `${base}bundle.js`).catch((err) => { clang = null; throw err; }));

type Init = { type: 'init'; modules: [string, WebAssembly.Module][]; resources: ArrayBuffer | null };
type Job = { id: number; source: string; memoryMb: number };

self.onmessage = async (e: MessageEvent<Init | Job>) => {
  if ('type' in e.data) {
    for (const [url, module] of e.data.modules) modules.set(url, module);
    resources = e.data.resources;
    return;
  }
  const { id, source, memoryMb } = e.data;
  const t0 = performance.now();
  const dec = new TextDecoder();
  let log = '';
  const sink = (b: Uint8Array | null) => { if (b) log += dec.decode(b, { stream: true }); };
  try {
    const { runClang } = await load();
    post({ id, phase: 'compiling' }); // toolchain is ready; the page's compile timeout starts now
    const out = await runClang(clangArgs(memoryMb), { 'main.cpp': source, bits: { 'stdc++.h': STDCXX_H } }, { stdout: sink, stderr: sink });
    // Make stack overflow a clean trap (see stackcheck.ts); keep the plain binary if that fails.
    const checked = addStackCheck(out['main.wasm']);
    const wasm = checked ?? out['main.wasm'];
    post({ id, ok: true, wasm, stackCheck: checked !== null, log, ms: Math.round(performance.now() - t0) }, [wasm.buffer]);
  } catch (err) {
    const isExit = typeof (err as { code?: unknown })?.code === 'number';
    post({ id, ok: false, log, ms: Math.round(performance.now() - t0), reason: isExit ? null : String((err as Error)?.message ?? err) });
  }
};
