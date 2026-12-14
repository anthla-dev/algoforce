import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';
import type { Checker } from '../core/types';
import { check, type CheckResult } from '../core/checkers';
import { diffWindow } from '../core/diff';
import { OVERFLOW_FLAG } from '../core/stackcheck';
import { FileStdout, OutputLimit, join, runProgram, trapKind } from './wasi';

const KEEP_STDERR = 256 * 1024;
const SEND_STDOUT = 256 * 1024;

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
