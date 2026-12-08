// Runs one compiled program against one input inside a fresh worker, so a timed-out or
// runaway case can be killed with worker.terminate(). The output is also compared here,
// off the main thread, so a large output can't freeze the page.
//
// Messages to the page: {type:'started'} just before the program runs (the page starts the
// time-limit timer then), {type:'finished'} as soon as it stops (the page stops the timer), and
// {type:'result', ...} once the output has been compared.
import { ConsoleStdout, File, OpenFile, WASI, WASIProcExit, wasi } from '@bjorn3/browser_wasi_shim';
import type { Checker } from '../types';
import { check, type CheckResult } from './checkers';
import { diffWindow } from './diff';
import { OVERFLOW_FLAG } from './stackcheck';

class OutputLimit extends Error {}
const KEEP_STDERR = 256 * 1024;
const SEND_STDOUT = 256 * 1024; // bytes sent back for display; the full output stays here

// wasi-libc line-buffers stdout when it looks like a terminal, and the shim's ConsoleStdout
// reports a character device. A judge writes stdout to a file, which is fully buffered, so
// report a regular file: printing 10^6 lines with printf drops from ~830 ms to ~80 ms.
class FileStdout extends ConsoleStdout {
  fd_fdstat_get() {
    const fdstat = new wasi.Fdstat(wasi.FILETYPE_REGULAR_FILE, 0);
    fdstat.fs_rights_base = BigInt(wasi.RIGHTS_FD_WRITE);
    return { ret: 0, fdstat };
  }
}

function join(chunks: Uint8Array[], total: number): Uint8Array {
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

// JSPI runs the program on its own stack segment. In Chromium 158 that roughly doubled the deepest
// recursion that fits: a DFS went from about 7,000 to about 12,000 frames.
type Promising = (f: () => void) => () => Promise<void>;
const promising = (WebAssembly as unknown as { promising?: Promising }).promising;

async function runProgram(runtime: WASI, instance: WebAssembly.Instance): Promise<number> {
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

function trapKind(err: unknown, overflowed: boolean): string {
  if (err instanceof OutputLimit) return 'OLE';
  if (overflowed) return 'STACK_OVERFLOW';
  const msg = String((err as Error)?.message ?? err);
  if (/call stack|too much recursion/i.test(msg)) return 'STACK';
  if (/out of bounds|memory access/i.test(msg)) return 'SIGSEGV';
  if (/divide by zero|remainder by zero|integer overflow|unrepresentable/i.test(msg)) return 'SIGFPE';
  if (/unreachable/i.test(msg)) return 'SIGABRT';
  return `ERROR:${msg}`;
}

interface Job {
  wasm: Uint8Array;
  input: Uint8Array;
  outputLimit: number;
  expected: string | null;
  checker: Checker;
  eps: number;
}

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

self.onmessage = async (e: MessageEvent<Job>) => {
  const { wasm, input, outputLimit, expected, checker, eps } = e.data;
  const out: Uint8Array[] = [], err: Uint8Array[] = [];
  let outBytes = 0, stored = 0, errBytes = 0, exit = 0, trap: string | null = null, wallMs = 0;
  let memory: WebAssembly.Memory | null = null;
  let instance: WebAssembly.Instance | null = null;
  const stdout = new FileStdout((b) => {
    outBytes += b.length;
    if (outBytes > outputLimit) throw new OutputLimit();
    out.push(b);
    stored += b.length;
  });
  const stderr = new ConsoleStdout((b) => { if (errBytes < KEEP_STDERR) { err.push(b); errBytes += b.length; } });
  try {
    const runtime = new WASI(['main'], [], [new OpenFile(new File(input)), stdout, stderr]);
    const module = await WebAssembly.compile(wasm as BufferSource);
    instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: runtime.wasiImport as never });
    memory = instance.exports.memory as WebAssembly.Memory;
    post({ type: 'started' });
    const t0 = performance.now();
    try { exit = await runProgram(runtime, instance); } finally { wallMs = Math.round(performance.now() - t0); }
  } catch (e2) {
    const flag = instance?.exports[OVERFLOW_FLAG] as WebAssembly.Global | undefined;
    trap = trapKind(e2, flag?.value === 1);
  }
  post({ type: 'finished' });

  let result: CheckResult | null = null;
  let diff: ReturnType<typeof diffWindow> | null = null;
  if (trap === null && exit === 0 && expected !== null) {
    const text = new TextDecoder().decode(join(out, stored));
    result = check(checker, expected, text, eps);
    if (!result.ok) diff = diffWindow(expected, text, result.expectedLine, result.actualLine);
  }
  const head = join(out, Math.min(stored, SEND_STDOUT)), stderrBytes = join(err, errBytes);
  post({
    type: 'result', exit, trap, wallMs, memoryKb: memory ? memory.buffer.byteLength >> 10 : 0,
    stdout: head, stderr: stderrBytes, stdoutBytes: outBytes, check: result, diff,
  }, [head.buffer, stderrBytes.buffer]);
};
