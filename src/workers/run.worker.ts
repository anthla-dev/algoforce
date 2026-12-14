import { ConsoleStdout, File, OpenFile } from '@bjorn3/browser_wasi_shim';
import { check, type CheckResult } from '../core/checkers';
import { diffWindow } from '../core/diff';
import type { RunJob, RunnerMessage } from '../core/protocol';
import type { DiffWindow } from '../core/run';
import { FileStdout, OutputLimit, join, post, runWasm } from './wasi';

const KEEP_STDERR = 256 * 1024;
const SEND_STDOUT = 256 * 1024;

const send = (message: RunnerMessage, transfer: Transferable[] = []) => post(message, transfer);

self.onmessage = async (e: MessageEvent<RunJob>) => {
  const { wasm, input, outputLimit, expected, checker, eps } = e.data;
  const out: Uint8Array[] = [];
  const err: Uint8Array[] = [];
  let outBytes = 0;
  let stored = 0;
  let errBytes = 0;
  const stdout = new FileStdout((b) => {
    outBytes += b.length;
    if (outBytes > outputLimit) throw new OutputLimit();
    out.push(b);
    stored += b.length;
  });
  const stderr = new ConsoleStdout((b) => {
    if (errBytes < KEEP_STDERR) {
      err.push(b);
      errBytes += b.length;
    }
  });
  const exit = await runWasm(wasm, [new OpenFile(new File(input)), stdout, stderr], () => send({ type: 'started' }));
  send({ type: 'finished' });

  let result: CheckResult | null = null;
  let diff: DiffWindow | null = null;
  if (exit.trap === null && exit.exit === 0 && expected !== null) {
    const text = new TextDecoder().decode(join(out, stored));
    result = check(checker, expected, text, eps);
    if (!result.ok) diff = diffWindow(expected, text, result.expectedLine, result.actualLine);
  }
  const head = join(out, Math.min(stored, SEND_STDOUT));
  const stderrBytes = join(err, errBytes);
  send({ type: 'result', ...exit, stdout: head, stderr: stderrBytes, stdoutBytes: outBytes, check: result, diff }, [head.buffer, stderrBytes.buffer]);
};
