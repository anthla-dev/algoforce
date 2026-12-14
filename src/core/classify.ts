import { formatBytes } from './format';
import { LIMITS, judgedTimeMs, stackMb } from './limits';
import type { Trap } from './protocol';
import type { Verdict } from './verdicts';

export interface ObservedRun {
  exit: number;
  trap: Trap | null;
  wallMs: number;
  memoryKb: number;
  timedOut: boolean;
  stderr: string;
  error: string | null;
}

const OOM = ['bad_alloc', 'allocation-size-too-big', 'requested allocation size'];
const HINTS: Partial<Record<Trap['kind'], string>> = {
  SIGSEGV: 'out-of-bounds memory access, null pointer, or overflowing a fixed-size array',
  SIGFPE: 'arithmetic error, e.g. integer division by zero',
  SIGABRT: 'aborted: failed assert, abort(), or a library check',
};

export function classify(r: ObservedRun, timeLimitMs: number, memoryLimitMb: number): { verdict: Verdict; reason: string } | null {
  const fail = (verdict: Verdict, reason: string) => ({ verdict, reason });
  if (r.error === 'cancelled') return fail('SKIP', 'cancelled');
  if (r.error) return fail('IE', r.error);
  const limit = judgedTimeMs(timeLimitMs);
  const mlKb = memoryLimitMb * 1024;
  const basis = `${timeLimitMs} ms × ${LIMITS.timeAllowance} for WebAssembly`;
  if (r.timedOut) return fail('TLE', `stopped after ${r.wallMs} ms; the limit is ${limit} ms (${basis})`);
  if (r.wallMs > limit) return fail('TLE', `wall time ${r.wallMs} ms exceeds ${limit} ms (${basis})`);
  if (r.trap?.kind === 'OLE') return fail('OLE', `output exceeded ${formatBytes(LIMITS.outputBytes)}`);
  const oom = OOM.find((m) => r.stderr.includes(m));
  const crashed = r.trap !== null || r.exit !== 0;
  if (r.memoryKb > mlKb) return fail('MLE', `memory ${(r.memoryKb / 1024).toFixed(1)} MB exceeds ${memoryLimitMb} MB`);
  if (crashed && oom) return fail('MLE', `${oom} (allocation failed at the memory limit)`);
  if (r.trap?.kind === 'SIGABRT' && r.memoryKb >= 0.95 * mlKb) {
    return fail('MLE', `aborted at ${(r.memoryKb / 1024).toFixed(1)} MB, within 5% of the ${memoryLimitMb} MB limit (likely an allocation failure)`);
  }
  if (r.trap?.kind === 'STACK_OVERFLOW') {
    return fail('RE', `stack overflow: the program needed more than its ${stackMb(memoryLimitMb)} MB stack; move large arrays out of recursive functions or make them global`);
  }
  if (r.trap?.kind === 'STACK') {
    return fail('RE', 'browser stack limit: recursion is too deep for the browser (native GCC allows far deeper); try an iterative version');
  }
  if (r.trap?.kind === 'ERROR') return fail('RE', r.trap.message);
  if (r.trap) {
    const hint = HINTS[r.trap.kind];
    return fail('RE', `trapped with ${r.trap.kind}${hint ? ` (${hint})` : ''}`);
  }
  if (r.exit !== 0) {
    const last = r.stderr.split('\n').map((x) => x.trim()).filter(Boolean).pop() ?? '';
    return fail('RE', `exit code ${r.exit}${last ? `: ${last.slice(0, 200)}` : ''}`);
  }
  return null;
}
