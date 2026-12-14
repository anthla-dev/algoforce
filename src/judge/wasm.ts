import { ConsoleStdout, WASI, WASIProcExit, wasi } from '@bjorn3/browser_wasi_shim';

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

type Promising = (f: () => void) => () => Promise<void>;
const promising = (WebAssembly as unknown as { promising?: Promising }).promising;

export async function runProgram(runtime: WASI, instance: WebAssembly.Instance): Promise<number> {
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

export function trapKind(err: unknown, overflowed: boolean): string {
  if (err instanceof OutputLimit) return 'OLE';
  if (overflowed) return 'STACK_OVERFLOW';
  const msg = String((err as Error)?.message ?? err);
  if (/call stack|too much recursion/i.test(msg)) return 'STACK';
  if (/out of bounds|memory access/i.test(msg)) return 'SIGSEGV';
  if (/divide by zero|remainder by zero|integer overflow|unrepresentable/i.test(msg)) return 'SIGFPE';
  if (/unreachable/i.test(msg)) return 'SIGABRT';
  return `ERROR:${msg}`;
}
