// Maps what a browser run observed to a verdict (counterpart of classify() in backend/app/judge.py).
import type { Verdict } from '../types';
import { stackMb } from './limits';

export interface RawRun {
  exit: number;
  trap: string | null;      // OLE | STACK | STACK_OVERFLOW | SIGSEGV | SIGFPE | SIGABRT | ERROR:<message>
  wallMs: number;
  memoryKb: number;         // final WebAssembly memory size, includes the reserved stack
  timedOut: boolean;
  stderr: string;
  stdoutBytes: number;
  error?: string;           // the runner itself failed ('cancelled' is handled by the caller)
}

const OOM = ['bad_alloc', 'allocation-size-too-big', 'requested allocation size'];
const HINTS: Record<string, string> = {
  SIGSEGV: 'out-of-bounds memory access, null pointer, or overflowing a fixed-size array',
  SIGFPE: 'arithmetic error, e.g. integer division by zero',
  SIGABRT: 'aborted: failed assert, abort(), or a library check',
};

export function classify(r: RawRun, tlMs: number, mlMb: number, allowance: number): [Verdict | null, string, string | null] {
  if (r.error === 'cancelled') return ['SKIP', 'cancelled', null];
  if (r.error) return ['IE', r.error, null];
  const limit = Math.round(tlMs * allowance), mlKb = mlMb * 1024;
  const basis = `${tlMs} ms × ${allowance} for WebAssembly`;
  if (r.timedOut) return ['TLE', `stopped after ${r.wallMs} ms; the limit is ${limit} ms (${basis})`, null];
  if (r.wallMs > limit) return ['TLE', `wall time ${r.wallMs} ms exceeds ${limit} ms (${basis})`, null];
  if (r.trap === 'OLE') return ['OLE', 'output exceeded 64 MB', null];
  const oom = OOM.find((m) => r.stderr.includes(m));
  const crashed = r.trap !== null || r.exit !== 0;
  if (r.memoryKb > mlKb) return ['MLE', `memory ${(r.memoryKb / 1024).toFixed(1)} MB exceeds ${mlMb} MB`, null];
  if (crashed && oom) return ['MLE', `${oom} (allocation failed at the memory limit)`, null];
  if (r.trap === 'SIGABRT' && r.memoryKb >= 0.95 * mlKb)
    return ['MLE', `aborted at ${(r.memoryKb / 1024).toFixed(1)} MB, within 5% of the ${mlMb} MB limit (likely an allocation failure)`, null];
  if (r.trap === 'STACK_OVERFLOW')
    return ['RE', `stack overflow: the program needed more than its ${stackMb(mlMb)} MB stack; move large arrays out of recursive functions or make them global`, 'STACK'];
  if (r.trap === 'STACK')
    return ['RE', 'browser stack limit: recursion is too deep for the browser (native GCC allows far deeper); try an iterative version', 'STACK'];
  if (r.trap) {
    const hint = HINTS[r.trap];
    return ['RE', r.trap.startsWith('ERROR:') ? r.trap.slice(6) : `trapped with ${r.trap}${hint ? ` (${hint})` : ''}`, r.trap.startsWith('ERROR:') ? null : r.trap];
  }
  if (r.exit !== 0) {
    const last = r.stderr.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? '';
    return ['RE', `exit code ${r.exit}${last ? `: ${last.slice(0, 200)}` : ''}`, null];
  }
  return [null, '', null];
}
