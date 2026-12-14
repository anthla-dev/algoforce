import type { CaseResult, Checker, Diagnostic, RunEvent, Standard, TestCase, Verdict } from '../core/types';
import type { CheckResult } from '../core/checkers';
import type { diffWindow } from '../core/diff';
import { classify, type RawRun } from '../core/classify';
import { clangArgs } from '../core/flags';
import { LIMITS, clamp, stackMb } from '../core/limits';

declare const __CLANG_VERSION__: string;
const MB = 1024 * 1024;
const OUTPUT_LIMIT = 64 * MB, SHOW_STDOUT = 64 * 1024, SHOW_STDERR = 16 * 1024, GRACE_MS = 500, TIME_ALLOWANCE = 2;
const COMPILE_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS = 30_000;
const CHECK_TIMEOUT_MS = 60_000;

export interface RunRequest {
  std: Standard; source: string; tests: TestCase[];
  time_limit_ms: number; memory_limit_mb: number; checker: Checker; eps: number;
}

interface Control {
  cancelled: boolean;
  abort: (() => void) | null;
}

class Run implements Control {
  id = crypto.randomUUID().slice(0, 16);
  events: RunEvent[] = [];
  listeners = new Set<(e: RunEvent) => void>();
  finished = false;
  cancelled = false;
  abort: (() => void) | null = null;
  emit(ev: RunEvent) {
    this.events.push(ev);
    if (ev.type === 'done' || ev.type === 'error') this.finished = true;
    this.listeners.forEach((l) => l(ev));
  }
}
const RUNS = new Map<string, Run>();

let compiler: Worker | null = null;
const toolchain = { modules: new Map<string, WebAssembly.Module>(), resources: null as ArrayBuffer | null };

function newCompiler(): Worker {
  const w = new Worker(new URL('../workers/compile.worker.ts', import.meta.url), { type: 'module' });
  w.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type === 'module') toolchain.modules.set(e.data.url, e.data.module);
    else if (e.data?.type === 'resources') toolchain.resources = e.data.bytes;
  });
  if (toolchain.modules.size) {
    w.postMessage({ type: 'init', modules: [...toolchain.modules], resources: toolchain.resources?.slice(0) ?? null });
  }
  return w;
}
let msgId = 0;
const wasmCache = new Map<string, Uint8Array>();
export type Compiled = { ok: boolean; wasm?: Uint8Array; log: string; ms: number; reason?: string | null; cached?: boolean };

async function sha256(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let compileQueue: Promise<unknown> = Promise.resolve();

function compileArgs(ctl: Control, source: string, args: string[], name = 'main.cpp'): Promise<Compiled> {
  const task = compileQueue.then(() => compileNow(ctl, source, args, name));
  compileQueue = task.catch(() => undefined);
  return task;
}

async function compileNow(ctl: Control, source: string, args: string[], name: string): Promise<Compiled> {
  if (ctl.cancelled) return { ok: false, log: '', ms: 0, reason: 'cancelled' };
  const key = await sha256(`${__CLANG_VERSION__}\0${name}\0${args.join('\0')}\0${source}`);
  const hit = wasmCache.get(key);
  if (hit) return { ok: true, wasm: hit, log: '', ms: 0, cached: true };
  const w = (compiler ??= newCompiler());
  const id = ++msgId;
  const res = await new Promise<Compiled>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const discard = () => { if (compiler === w) compiler = null; w.terminate(); };
    const done = (r: Compiled) => {
      clearTimeout(timer); w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); ctl.abort = null;
      if (!r.ok && r.reason) discard();
      resolve(r);
    };
    const onMsg = (e: MessageEvent) => {
      if (e.data.id !== id) return;
      if (e.data.phase === 'compiling') {
        timer = setTimeout(() => done({ ok: false, log: '', ms: COMPILE_TIMEOUT_MS, reason: `compiling took longer than ${COMPILE_TIMEOUT_MS / 1000} s` }), COMPILE_TIMEOUT_MS);
      } else done(e.data);
    };
    const onErr = (e: ErrorEvent) => done({ ok: false, log: '', ms: 0, reason: e.message || 'the compiler worker crashed' });
    ctl.abort = () => done({ ok: false, log: '', ms: 0, reason: 'cancelled' });
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    w.postMessage({ id, source, args, name });
  });
  if (res.ok && res.wasm) {
    wasmCache.set(key, res.wasm.slice());
    if (wasmCache.size > 16) wasmCache.delete(wasmCache.keys().next().value!);
  }
  return res;
}

const DIAG = /^(?:.*\/)?main\.cpp:(\d+):(?:(\d+):)?\s*(?:fatal error|error|warning)\s*:\s*(.*)$/;
function diagnostics(log: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const raw of log.split('\n')) {
    const m = DIAG.exec(raw.trim());
    if (m) out.push({ line: +m[1], column: +(m[2] ?? 1), severity: /warning\s*:/.test(raw) ? 'warning' : 'error', message: m[3].trim().slice(0, 500) });
  }
  return out.slice(0, 200);
}

type CaseRun = RawRun & { stdout: Uint8Array; stderrBytes: Uint8Array; check: CheckResult | null; diff: ReturnType<typeof diffWindow> | null };

function runCase(run: Run, wasm: Uint8Array, req: RunRequest, c: TestCase, killAfterMs: number): Promise<CaseRun> {
  const w = new Worker(new URL('../workers/run.worker.ts', import.meta.url), { type: 'module' });
  const empty = new Uint8Array(0);
  const blank: CaseRun = { exit: 0, trap: null, wallMs: 0, memoryKb: 0, timedOut: false, stderr: '', stdoutBytes: 0, stdout: empty, stderrBytes: empty, check: null, diff: null };
  return new Promise((resolve) => {
    let startedAt = 0;
    const finish = (r: Partial<CaseRun> & { error?: string }) => {
      clearTimeout(timer); w.terminate(); run.abort = null; resolve({ ...blank, ...r });
    };
    let timer = setTimeout(() => finish({ error: 'the program did not start within 30 s' }), START_TIMEOUT_MS);
    run.abort = () => finish({ error: 'cancelled' });
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'started') {
        clearTimeout(timer);
        startedAt = performance.now();
        timer = setTimeout(() => finish({ timedOut: true, wallMs: Math.round(performance.now() - startedAt) }), killAfterMs);
      } else if (m.type === 'finished') {
        clearTimeout(timer);
        timer = setTimeout(() => finish({ error: 'comparing the output took longer than 60 s' }), CHECK_TIMEOUT_MS);
      } else if (m.type === 'result') {
        finish({ ...m, stderrBytes: m.stderr, stderr: '' });
      }
    };
    w.onerror = (e) => finish({ error: e.message || 'the runner worker crashed' });
    const text = c.input.replace(/\r\n/g, '\n');
    w.postMessage({
      wasm: wasm.slice(), input: new TextEncoder().encode(text && !text.endsWith('\n') ? `${text}\n` : text),
      outputLimit: OUTPUT_LIMIT, expected: c.expected, checker: req.checker, eps: req.eps,
    });
  });
}

const tail = (s: string, n: number): [string, boolean] => (s.length <= n ? [s, false] : [`…${s.slice(-n)}`, true]);

async function judgeCase(run: Run, wasm: Uint8Array, req: RunRequest, c: TestCase, allowance: number): Promise<CaseResult> {
  const raw = await runCase(run, wasm, req, c, Math.round(req.time_limit_ms * allowance) + GRACE_MS);
  const dec = new TextDecoder();
  const outText = dec.decode(raw.stdout), errText = dec.decode(raw.stderrBytes);
  raw.stderr = errText;
  if (raw.memoryKb) raw.memoryKb = Math.max(0, raw.memoryKb - stackMb(req.memory_limit_mb) * 1024);
  let [verdict, reason, signal] = classify(raw, req.time_limit_ms, req.memory_limit_mb, allowance);
  let checker: string | null = null;
  let diff: CaseResult['diff'] = null;
  if (verdict === null) {
    if (c.expected === null || !c.expected.trim()) [verdict, reason] = ['RAN', 'no expected output to compare against'];
    else if (raw.check) {
      verdict = raw.check.ok ? 'AC' : 'WA';
      checker = raw.check.message;
      diff = raw.diff;
    } else [verdict, reason] = ['IE', 'the output was not compared'];
  }
  const [stderr, stderrCut] = tail(errText, SHOW_STDERR);
  return {
    id: c.id, verdict: verdict as Verdict, reason, checker, time_ms: raw.wallMs, wall_ms: raw.wallMs, memory_kb: raw.memoryKb,
    exit_code: raw.trap ? null : raw.exit, signal, stdout: outText.slice(0, SHOW_STDOUT), stdout_bytes: raw.stdoutBytes,
    stdout_truncated: outText.length > SHOW_STDOUT || raw.stdout.length < raw.stdoutBytes, stderr, stderr_truncated: stderrCut, diff, diagnostics: [],
  };
}

async function execute(run: Run, req: RunRequest) {
  try {
    run.emit({ type: 'compiling', std: req.std });
    const comp = await compileArgs(run, req.source, clangArgs(req.memory_limit_mb, req.std));
    const output = comp.log.slice(0, 256 * 1024);
    const diags = diagnostics(output);
    const tooBig = !comp.ok && /maximum memory too small, (\d+) bytes needed/.exec(output);
    run.emit({ type: 'compile', ok: comp.ok || !!tooBig, cached: !!comp.cached, time_ms: comp.ms, output, reason: tooBig ? null : comp.reason ?? null, diagnostics: diags });
    if (tooBig) {
      const needMb = Math.ceil(Number(tooBig[1]) / MB) - stackMb(req.memory_limit_mb);
      const reason = `global and static data need about ${needMb} MB, more than the ${req.memory_limit_mb} MB limit (large global arrays)`;
      for (const c of req.tests) {
        run.emit({ type: 'case_start', id: c.id });
        run.emit({ type: 'case', result: { id: c.id, verdict: 'MLE', reason, time_ms: 0, wall_ms: 0, memory_kb: needMb * 1024, diagnostics: [] } });
      }
      run.emit({ type: 'done', verdict: 'MLE', passed: 0, total: req.tests.length, max_time_ms: 0, max_memory_kb: needMb * 1024, first_failed: req.tests[0]?.id ?? null });
      return;
    }
    if (!comp.ok || !comp.wasm) {
      run.emit({ type: 'done', verdict: 'CE', passed: 0, total: req.tests.length, max_time_ms: 0, max_memory_kb: 0, first_failed: null });
      return;
    }
    const results: CaseResult[] = [];
    const runStart = performance.now();
    for (const c of req.tests) {
      let r: CaseResult;
      if (run.cancelled) r = { id: c.id, verdict: 'SKIP', reason: 'cancelled' };
      else if (performance.now() - runStart > LIMITS.runBudgetMs) {
        r = { id: c.id, verdict: 'SKIP', reason: `not run: a run stops starting new cases after ${LIMITS.runBudgetMs / 60_000} minutes` };
      } else {
        run.emit({ type: 'case_start', id: c.id });
        r = await judgeCase(run, comp.wasm, req, c, TIME_ALLOWANCE);
      }
      results.push(r);
      run.emit({ type: 'case', result: r });
    }
    const failed = results.find((r) => !['AC', 'RAN', 'SKIP'].includes(r.verdict));
    const overall: Verdict = failed ? failed.verdict : results.some((r) => r.verdict === 'SKIP') ? 'SKIP'
      : results.some((r) => r.verdict === 'RAN') ? 'RAN' : 'AC';
    run.emit({
      type: 'done', verdict: overall, passed: results.filter((r) => r.verdict === 'AC').length, total: results.length,
      max_time_ms: Math.max(0, ...results.map((r) => r.time_ms ?? 0)), max_memory_kb: Math.max(0, ...results.map((r) => r.memory_kb ?? 0)),
      first_failed: failed?.id ?? null,
    });
  } catch (e) {
    run.emit({ type: 'error', message: `${(e as Error).name}: ${(e as Error).message}` });
  }
}

export function startRun(req: RunRequest): string {
  if (!req.tests.length) throw new Error('no test cases');
  if (req.tests.length > LIMITS.maxCases) throw new Error(`at most ${LIMITS.maxCases} cases per run`);
  req = {
    ...req,
    time_limit_ms: clamp(req.time_limit_ms, LIMITS.minTimeMs, LIMITS.maxTimeMs),
    memory_limit_mb: clamp(req.memory_limit_mb, LIMITS.minMemoryMb, LIMITS.maxMemoryMb),
  };
  for (const [id, r] of [...RUNS]) if (RUNS.size > 30 && r.finished) RUNS.delete(id);
  const run = new Run();
  RUNS.set(run.id, run);
  setTimeout(() => void execute(run, req), 0);
  return run.id;
}

export function subscribeRun(id: string, onEvent: (e: RunEvent) => void): () => void {
  const run = RUNS.get(id);
  if (!run) { onEvent({ type: 'error', message: 'run not found' }); return () => {}; }
  run.events.forEach(onEvent);
  run.listeners.add(onEvent);
  return () => run.listeners.delete(onEvent);
}

export function compileProgram(source: string, args: string[], name = 'main.cpp') {
  const ctl: Control = { cancelled: false, abort: null };
  return {
    result: compileArgs(ctl, source, args, name),
    cancel: () => {
      ctl.cancelled = true;
      ctl.abort?.();
    },
  };
}

export function cancelRun(id: string) {
  const run = RUNS.get(id);
  if (run) { run.cancelled = true; run.abort?.(); }
}
