import { classify, type ObservedRun } from '../core/classify';
import { parseDiagnostics } from '../core/diagnostics';
import { LIMITS, MB, clamp, killAfterMs, programMemoryKb, stackMb } from '../core/limits';
import type { Problem, TestCase } from '../core/problem';
import type { RunJob, RunnerMessage } from '../core/protocol';
import type { CaseResult, RunEvent } from '../core/run';
import { clangArgs } from '../core/toolchain';
import { isFailure, overallVerdict, type Verdict } from '../core/verdicts';
import { compile } from './compiler';

export type RunRequest = Pick<Problem, 'std' | 'source' | 'tests' | 'timeLimitMs' | 'memoryLimitMb' | 'checker' | 'eps'>;

export interface RunHandle {
  cancel: () => void;
}

interface Control {
  cancelled: boolean;
  abort: (() => void) | null;
}

type CaseRun = Omit<ObservedRun, 'memoryKb' | 'stderr'> & {
  memoryBytes: number;
  stdout: Uint8Array;
  stderr: Uint8Array;
  stdoutBytes: number;
  check: Extract<RunnerMessage, { type: 'result' }>['check'];
  diff: CaseResult['diff'];
};

const START_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 60_000;
const COMPILE_LOG_CHARS = 256 * 1024;

function runCase(control: Control, wasm: Uint8Array, request: RunRequest, test: TestCase): Promise<CaseRun> {
  const w = new Worker(new URL('../workers/run.worker.ts', import.meta.url), { type: 'module' });
  const empty = new Uint8Array(0);
  const blank: CaseRun = {
    exit: 0, trap: null, wallMs: 0, memoryBytes: 0, timedOut: false, error: null,
    stdout: empty, stderr: empty, stdoutBytes: 0, check: null, diff: null,
  };
  return new Promise((resolve) => {
    let startedAt = 0;
    const finish = (r: Partial<CaseRun>) => {
      clearTimeout(timer);
      w.terminate();
      control.abort = null;
      resolve({ ...blank, ...r });
    };
    let timer = setTimeout(() => finish({ error: `the program did not start within ${START_TIMEOUT_MS / 1000} s` }), START_TIMEOUT_MS);
    control.abort = () => finish({ error: 'cancelled' });
    w.onmessage = (e: MessageEvent<RunnerMessage>) => {
      const m = e.data;
      if (m.type === 'started') {
        clearTimeout(timer);
        startedAt = performance.now();
        timer = setTimeout(() => finish({ timedOut: true, wallMs: Math.round(performance.now() - startedAt) }), killAfterMs(request.timeLimitMs));
      } else if (m.type === 'finished') {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ error: `comparing the output took longer than ${CHECK_TIMEOUT_MS / 1000} s` }), CHECK_TIMEOUT_MS);
      } else {
        finish(m);
      }
    };
    w.onerror = (e) => finish({ error: e.message || 'the runner worker crashed' });
    const text = test.input.replace(/\r\n/g, '\n');
    const job: RunJob = {
      wasm: wasm.slice(),
      input: new TextEncoder().encode(text && !text.endsWith('\n') ? `${text}\n` : text),
      outputLimit: LIMITS.outputBytes,
      expected: test.expected,
      checker: request.checker,
      eps: request.eps,
    };
    w.postMessage(job);
  });
}

const tail = (s: string, n: number): [string, boolean] => (s.length <= n ? [s, false] : [`…${s.slice(-n)}`, true]);

async function judgeCase(control: Control, wasm: Uint8Array, request: RunRequest, test: TestCase): Promise<CaseResult> {
  const raw = await runCase(control, wasm, request, test);
  const decoder = new TextDecoder();
  const stdout = decoder.decode(raw.stdout);
  const stderr = decoder.decode(raw.stderr);
  const memoryKb = programMemoryKb(raw.memoryBytes, request.memoryLimitMb);
  const failed = classify({ ...raw, memoryKb, stderr }, request.timeLimitMs, request.memoryLimitMb);
  let verdict: Verdict;
  let reason = '';
  let checkMessage: string | null = null;
  let diff: CaseResult['diff'] = null;
  if (failed) ({ verdict, reason } = failed);
  else if (test.expected === null) [verdict, reason] = ['RAN', 'no expected output to compare against'];
  else if (raw.check) {
    verdict = raw.check.ok ? 'AC' : 'WA';
    checkMessage = raw.check.message;
    diff = raw.diff;
  } else [verdict, reason] = ['IE', 'the output was not compared'];
  const [shownStderr, stderrTruncated] = tail(stderr, LIMITS.shownStderrChars);
  return {
    id: test.id,
    verdict,
    reason,
    checkMessage,
    timeMs: raw.wallMs,
    memoryKb,
    stdout: stdout.slice(0, LIMITS.shownStdoutChars),
    stdoutBytes: raw.stdoutBytes,
    stdoutTruncated: stdout.length > LIMITS.shownStdoutChars || raw.stdout.length < raw.stdoutBytes,
    stderr: shownStderr,
    stderrTruncated,
    diff,
  };
}

async function execute(control: Control, request: RunRequest, emit: (event: RunEvent) => void) {
  try {
    if (!request.tests.length) throw new Error('no test cases');
    if (request.tests.length > LIMITS.maxCases) throw new Error(`at most ${LIMITS.maxCases} cases per run`);
    const job = compile(request.source, clangArgs(request.memoryLimitMb, request.std));
    control.abort = job.cancel;
    const compiled = await job.result;
    control.abort = null;
    const output = compiled.log.slice(0, COMPILE_LOG_CHARS);
    const tooBig = !compiled.ok && /maximum memory too small, (\d+) bytes needed/.exec(output);
    emit({
      type: 'compiled',
      result: {
        ok: compiled.ok || !!tooBig,
        cached: compiled.cached,
        timeMs: compiled.ms,
        output,
        reason: tooBig ? null : compiled.reason,
        diagnostics: parseDiagnostics(output),
      },
    });
    if (tooBig) {
      const needMb = Math.ceil(Number(tooBig[1]) / MB) - stackMb(request.memoryLimitMb);
      const reason = `global and static data need about ${needMb} MB, more than the ${request.memoryLimitMb} MB limit (large global arrays)`;
      for (const test of request.tests) {
        emit({ type: 'caseStarted', id: test.id });
        emit({ type: 'caseFinished', result: { id: test.id, verdict: 'MLE', reason, timeMs: 0, memoryKb: needMb * 1024 } });
      }
      emit({
        type: 'finished',
        summary: { verdict: 'MLE', passed: 0, total: request.tests.length, maxTimeMs: 0, maxMemoryKb: needMb * 1024, firstFailed: request.tests[0]?.id ?? null },
      });
      return;
    }
    if (!compiled.ok || !compiled.wasm) {
      emit({ type: 'finished', summary: { verdict: 'CE', passed: 0, total: request.tests.length, maxTimeMs: 0, maxMemoryKb: 0, firstFailed: null } });
      return;
    }
    const results: CaseResult[] = [];
    const startedAt = performance.now();
    for (const test of request.tests) {
      let result: CaseResult;
      if (control.cancelled) result = { id: test.id, verdict: 'SKIP', reason: 'cancelled' };
      else if (performance.now() - startedAt > LIMITS.runBudgetMs) {
        result = { id: test.id, verdict: 'SKIP', reason: `not run: a run stops starting new cases after ${LIMITS.runBudgetMs / 60_000} minutes` };
      } else {
        emit({ type: 'caseStarted', id: test.id });
        result = await judgeCase(control, compiled.wasm, request, test);
      }
      results.push(result);
      emit({ type: 'caseFinished', result });
    }
    emit({
      type: 'finished',
      summary: {
        verdict: overallVerdict(results.map((r) => r.verdict)),
        passed: results.filter((r) => r.verdict === 'AC').length,
        total: results.length,
        maxTimeMs: Math.max(0, ...results.map((r) => r.timeMs ?? 0)),
        maxMemoryKb: Math.max(0, ...results.map((r) => r.memoryKb ?? 0)),
        firstFailed: results.find((r) => isFailure(r.verdict))?.id ?? null,
      },
    });
  } catch (e) {
    emit({ type: 'failed', message: `${(e as Error).name}: ${(e as Error).message}` });
  }
}

export function startRun(request: RunRequest, onEvent: (event: RunEvent) => void): RunHandle {
  const control: Control = { cancelled: false, abort: null };
  void execute(control, {
    ...request,
    timeLimitMs: clamp(request.timeLimitMs, LIMITS.minTimeMs, LIMITS.maxTimeMs),
    memoryLimitMb: clamp(request.memoryLimitMb, LIMITS.minMemoryMb, LIMITS.maxMemoryMb),
    tests: request.tests.map((t) => ({ ...t, expected: t.expected?.trim() ? t.expected : null })),
  }, onEvent);
  return {
    cancel: () => {
      control.cancelled = true;
      control.abort?.();
    },
  };
}
