import { SOURCE } from '../core/files';
import type { CompilerMessage, CompilerRequest } from '../core/protocol';

export interface Compiled {
  ok: boolean;
  wasm: Uint8Array | null;
  log: string;
  ms: number;
  reason: string | null;
  cached: boolean;
}

export interface CompileJob {
  result: Promise<Compiled>;
  cancel: () => void;
}

interface Control {
  cancelled: boolean;
  abort: (() => void) | null;
}

const TIMEOUT_MS = 60_000;
const CACHED_PROGRAMS = 16;

let worker: Worker | null = null;
let nextId = 0;
let queue: Promise<unknown> = Promise.resolve();
const toolchain = { modules: new Map<string, WebAssembly.Module>(), resources: null as ArrayBuffer | null };
const programs = new Map<string, Uint8Array>();

const failure = (reason: string | null, ms = 0): Compiled => ({ ok: false, wasm: null, log: '', ms, reason, cached: false });

const send = (w: Worker, message: CompilerRequest) => w.postMessage(message);

function startWorker(): Worker {
  const w = new Worker(new URL('../workers/compile.worker.ts', import.meta.url), { type: 'module' });
  w.addEventListener('message', (e: MessageEvent<CompilerMessage>) => {
    if (e.data.type === 'module') toolchain.modules.set(e.data.url, e.data.module);
    else if (e.data.type === 'resources') toolchain.resources = e.data.bytes;
  });
  if (toolchain.modules.size) send(w, { type: 'init', modules: [...toolchain.modules], resources: toolchain.resources?.slice(0) ?? null });
  return w;
}

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function build(w: Worker, control: Control, source: string, args: string[], name: string): Promise<Compiled> {
  const id = ++nextId;
  return new Promise<Compiled>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (r: Compiled) => {
      clearTimeout(timer);
      w.removeEventListener('message', onMessage);
      w.removeEventListener('error', onError);
      control.abort = null;
      if (!r.ok && r.reason) {
        if (worker === w) worker = null;
        w.terminate();
      }
      resolve(r);
    };
    const onMessage = (e: MessageEvent<CompilerMessage>) => {
      const m = e.data;
      if ((m.type !== 'compiling' && m.type !== 'compiled') || m.id !== id) return;
      if (m.type === 'compiling') {
        timer = setTimeout(() => done(failure(`compiling took longer than ${TIMEOUT_MS / 1000} s`, TIMEOUT_MS)), TIMEOUT_MS);
      } else done({ ok: m.ok, wasm: m.wasm, log: m.log, ms: m.ms, reason: m.reason, cached: false });
    };
    const onError = (e: ErrorEvent) => done(failure(e.message || 'the compiler worker crashed'));
    control.abort = () => done(failure('cancelled'));
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    send(w, { type: 'compile', id, source, args, name });
  });
}

async function compileNow(control: Control, source: string, args: string[], name: string): Promise<Compiled> {
  if (control.cancelled) return failure('cancelled');
  const key = await sha256(`${__CLANG_VERSION__}\0${name}\0${args.join('\0')}\0${source}`);
  if (control.cancelled) return failure('cancelled');
  const hit = programs.get(key);
  if (hit) return { ok: true, wasm: hit, log: '', ms: 0, reason: null, cached: true };
  const result = await build((worker ??= startWorker()), control, source, args, name);
  if (result.ok && result.wasm) {
    programs.set(key, result.wasm.slice());
    if (programs.size > CACHED_PROGRAMS) programs.delete(programs.keys().next().value!);
  }
  return result;
}

export function compile(source: string, args: string[], name = SOURCE): CompileJob {
  const control: Control = { cancelled: false, abort: null };
  const result = queue.then(() => compileNow(control, source, args, name));
  queue = result.catch(() => undefined);
  return {
    result,
    cancel: () => {
      control.cancelled = true;
      control.abort?.();
    },
  };
}
