import STDCXX_H from './stdc++.h?raw';
import ASAN_C from './asan.c?raw';
import UBSAN_C from './ubsan.c?raw';
import { ASAN_RUNTIME, ASAN_RUNTIME_ARGS, PROGRAM, UBSAN_RUNTIME, UBSAN_RUNTIME_ARGS } from '../core/toolchain';
import { isPchError, pchStandard, withPch } from '../core/pch';
import type { CompilerMessage, CompilerRequest } from '../core/protocol';
import { addStackCheck } from '../core/stackcheck';
import { post } from './wasi';

type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, Uint8Array>>;
const send = (message: CompilerMessage, transfer: Transferable[] = []) => post(message, transfer);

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
const TAG = 'x-skeletal-url';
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
    send({ type: 'resources', bytes: bytes.slice(0) });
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
    send({ type: 'module', url, module });
  }
  return module;
};

let clang: Promise<{ runClang: RunClang }> | null = null;
const bundleUrl = `${base}bundle.js`;
const load = () => (clang ??= import(bundleUrl).catch((err) => { clang = null; throw err; }));

const pchStandards = new Set(Object.keys(__PCH__.files));
const headerNames = new Set(__PCH__.names);
const PCH_WAIT_MS = 3000;

type Precompiled = { bytes: Uint8Array | null; ready: Promise<Uint8Array | null>; waited: boolean };
const precompiled = new Map<string, Precompiled>();

function fetchPch(std: string): Precompiled {
  const known = precompiled.get(std);
  if (known) return known;
  const entry: Precompiled = { bytes: null, waited: false, ready: Promise.resolve(null) };
  entry.ready = realFetch(`${base}${__PCH__.files[std]}.bin`, { priority: 'low' })
    .then(async (res) => {
      if (!res.ok || !res.body) return null;
      entry.bytes = new Uint8Array(await (await gunzipped(res, {})).arrayBuffer());
      return entry.bytes;
    })
    .catch(() => null);
  precompiled.set(std, entry);
  return entry;
}

let toolchainLoaded: Promise<unknown> | null = null;
const RUNTIMES = [
  { object: ASAN_RUNTIME, args: ASAN_RUNTIME_ARGS, files: { 'asan.c': ASAN_C } },
  { object: UBSAN_RUNTIME, args: UBSAN_RUNTIME_ARGS, files: { 'ubsan.c': UBSAN_C } },
];
const runtimes = new Map<string, Promise<Uint8Array>>();

function runtimeObject(runClang: RunClang, { object, args, files }: (typeof RUNTIMES)[number]): Promise<Uint8Array> {
  const cached = runtimes.get(object);
  if (cached) return cached;
  const built = runClang(args, files, { stdout: null, stderr: null })
    .then((out) => out[object])
    .catch((err: unknown) => {
      runtimes.delete(object);
      throw err;
    });
  runtimes.set(object, built);
  return built;
}

async function runtimesFor(args: string[], runClang: RunClang): Promise<Record<string, Uint8Array>> {
  const needed = RUNTIMES.filter((r) => args.includes(r.object));
  return Object.fromEntries(await Promise.all(needed.map(async (r) => [r.object, await runtimeObject(runClang, r)])));
}

async function pchFor(std: string | null, runClang: RunClang): Promise<Uint8Array | null> {
  if (!std) return null;
  const entry = fetchPch(std);
  await (toolchainLoaded ??= runClang(['clang++', '--version'], {}, { stdout: null, stderr: null }).catch(() => (toolchainLoaded = null)));
  if (entry.bytes || entry.waited) return entry.bytes;
  entry.waited = true;
  return Promise.race([entry.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), PCH_WAIT_MS))]);
}

self.onmessage = async (e: MessageEvent<CompilerRequest>) => {
  if (e.data.type === 'init') {
    for (const [url, module] of e.data.modules) modules.set(url, module);
    resources = e.data.resources;
    return;
  }
  const { id, source, args, name } = e.data;
  const t0 = performance.now();
  let dec = new TextDecoder();
  let log = '';
  const sink = (b: Uint8Array | null) => { if (b) log += dec.decode(b, { stream: true }); };
  try {
    const { runClang } = await load();
    send({ type: 'compiling', id });
    const headers = { 'stdc++.h': STDCXX_H };
    const runtime = await runtimesFor(args, runClang);
    const pch = await pchFor(pchStandard(source, args, pchStandards, headerNames), runClang);
    const viaPch = pch && await runClang(withPch(args), { [name]: source, ...runtime, bits: { ...headers, 'stdc++.h.pch': pch } }, { stdout: sink, stderr: sink })
      .catch((err: unknown) => {
        if (!isPchError(log)) throw err;
        log = '';
        dec = new TextDecoder();
        return null;
      });
    const out = viaPch || await runClang(args, { [name]: source, ...runtime, bits: headers }, { stdout: sink, stderr: sink });
    const wasm = addStackCheck(out[PROGRAM]) ?? out[PROGRAM];
    send({ type: 'compiled', id, ok: true, wasm, log, ms: Math.round(performance.now() - t0), reason: null }, [wasm.buffer]);
  } catch (err) {
    const isExit = typeof (err as { code?: unknown })?.code === 'number';
    const reason = isExit ? null : String((err as Error)?.message ?? err);
    send({ type: 'compiled', id, ok: false, wasm: null, log, ms: Math.round(performance.now() - t0), reason });
  }
};
