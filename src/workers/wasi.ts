import { ConsoleStdout, Fd, WASI, WASIProcExit, wasi } from '@bjorn3/browser_wasi_shim';
import { backtrace } from '../core/backtrace';
import type { ProgramExit, Trap } from '../core/protocol';
import { OVERFLOW_FLAG } from '../core/stackcheck';

export class OutputLimit extends Error {}

export class FileStdout extends ConsoleStdout {
  fd_fdstat_get() {
    const fdstat = new wasi.Fdstat(wasi.FILETYPE_REGULAR_FILE, 0);
    fdstat.fs_rights_base = BigInt(wasi.RIGHTS_FD_WRITE);
    return { ret: 0, fdstat };
  }
}

export function join(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    if (o >= total) break;
    const part = c.length <= total - o ? c : c.subarray(0, total - o);
    out.set(part, o);
    o += part.length;
  }
  return out;
}

export const post = (message: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(message, transfer);

type Promising = (f: () => void) => () => Promise<void>;
const promising = (WebAssembly as unknown as { promising?: Promising }).promising;

async function start(runtime: WASI, instance: WebAssembly.Instance): Promise<number> {
  if (!promising) return runtime.start(instance as never);
  (runtime as unknown as { inst: WebAssembly.Instance }).inst = instance;
  try {
    await promising(instance.exports._start as () => void)();
    return 0;
  } catch (e) {
    if (e instanceof WASIProcExit) return e.code;
    throw e;
  }
}

function trapOf(err: unknown, overflowed: boolean): Trap {
  const message = String((err as Error)?.message ?? err);
  if (err instanceof OutputLimit) return { kind: 'OLE', message };
  if (overflowed) return { kind: 'STACK_OVERFLOW', message };
  if (/call stack|too much recursion/i.test(message)) return { kind: 'STACK', message };
  if (/out of bounds|memory access/i.test(message)) return { kind: 'SIGSEGV', message };
  if (/divide by zero|remainder by zero|integer overflow|unrepresentable/i.test(message)) return { kind: 'SIGFPE', message };
  if (/unreachable/i.test(message)) return { kind: 'SIGABRT', message };
  return { kind: 'ERROR', message };
}

function skeletalImports(fds: Fd[]) {
  return {
    backtrace() {
      const errors = Error as unknown as { stackTraceLimit?: number };
      const limit = errors.stackTraceLimit;
      errors.stackTraceLimit = 80;
      const stack = new Error().stack ?? '';
      errors.stackTraceLimit = limit;
      const text = backtrace(stack);
      if (text) fds[2]?.fd_write(new TextEncoder().encode(text));
    },
  };
}

export async function runWasm(wasm: Uint8Array, fds: Fd[], onStart: () => void): Promise<ProgramExit> {
  let instance: WebAssembly.Instance | null = null;
  let exit = 0;
  let trap: Trap | null = null;
  let wallMs = 0;
  try {
    const runtime = new WASI(['main'], [], fds);
    const module = await WebAssembly.compile(wasm as BufferSource);
    instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: runtime.wasiImport as never, skeletal: skeletalImports(fds) });
    onStart();
    const startedAt = performance.now();
    try {
      exit = await start(runtime, instance);
    } finally {
      wallMs = Math.round(performance.now() - startedAt);
    }
  } catch (err) {
    const flag = instance?.exports[OVERFLOW_FLAG] as WebAssembly.Global | undefined;
    trap = trapOf(err, flag?.value === 1);
  }
  const memory = instance?.exports.memory as WebAssembly.Memory | undefined;
  const shadow = (instance?.exports.__global_base as WebAssembly.Global | undefined)?.value ?? 0;
  return { exit, trap, wallMs, memoryBytes: Math.max(0, (memory?.buffer.byteLength ?? 0) - shadow) };
}
