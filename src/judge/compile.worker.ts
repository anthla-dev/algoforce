import type { Standard } from '../types';
import { clangArgs } from './flags';
import { STDCXX_H } from './header';
import { addStackCheck } from './stackcheck';

declare const __CLANG_VERSION__: string;
type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, Uint8Array>>;
const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

const base = new URL(`${import.meta.env.BASE_URL}clang/${__CLANG_VERSION__}/`, self.location.origin).href;
const realFetch = globalThis.fetch.bind(globalThis);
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

const modules = new Map<string, WebAssembly.Module>();
let resources: ArrayBuffer | null = null;
const TAG = 'x-algoforce-url';
const wasmHeaders = (url: string) => ({ 'content-type': 'application/wasm', [TAG]: url });
const tarHeaders = { 'content-type': 'application/x-tar' };

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(base) || url.endsWith('.js')) return realFetch(input, init);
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
const bundleUrl = `${base}bundle.js`;
const load = () => (clang ??= import(bundleUrl).catch((err) => { clang = null; throw err; }));

type Init = { type: 'init'; modules: [string, WebAssembly.Module][]; resources: ArrayBuffer | null };
type Job = { id: number; source: string; memoryMb: number; std: Standard };

self.onmessage = async (e: MessageEvent<Init | Job>) => {
  if ('type' in e.data) {
    for (const [url, module] of e.data.modules) modules.set(url, module);
    resources = e.data.resources;
    return;
  }
  const { id, source, memoryMb, std } = e.data;
  const t0 = performance.now();
  const dec = new TextDecoder();
  let log = '';
  const sink = (b: Uint8Array | null) => { if (b) log += dec.decode(b, { stream: true }); };
  try {
    const { runClang } = await load();
    post({ id, phase: 'compiling' });
    const out = await runClang(clangArgs(memoryMb, std), { 'main.cpp': source, bits: { 'stdc++.h': STDCXX_H } }, { stdout: sink, stderr: sink });
    const checked = addStackCheck(out['main.wasm']);
    const wasm = checked ?? out['main.wasm'];
    post({ id, ok: true, wasm, stackCheck: checked !== null, log, ms: Math.round(performance.now() - t0) }, [wasm.buffer]);
  } catch (err) {
    const isExit = typeof (err as { code?: unknown })?.code === 'number';
    post({ id, ok: false, log, ms: Math.round(performance.now() - t0), reason: isExit ? null : String((err as Error)?.message ?? err) });
  }
};
