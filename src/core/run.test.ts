import { describe, expect, it } from 'vitest';
import {
  IDLE_RUN, applyRunEvent, beginRun, casesToRun, compileFailure, forgetCase, isBusy, runningCase, type CaseResult, type CompileResult, type RunEvent, type RunState,
} from './run';

const tests = [
  { id: 'a', input: '1', expected: '1' },
  { id: 'b', input: '2', expected: '2' },
  { id: 'c', input: '3', expected: null },
];

const result = (id: string, verdict: CaseResult['verdict']): CaseResult => ({ id, verdict, reason: '' });
const play = (state: RunState, ...events: RunEvent[]) => events.reduce(applyRunEvent, state);
const compiled = (ok: boolean): RunEvent => ({
  type: 'compiled',
  result: { ok, cached: false, timeMs: 5, output: '', reason: null, diagnostics: [] },
});

describe('run state', () => {
  it('queues the chosen cases, keeps earlier results of the others and clears the last summary', () => {
    const before = play(beginRun(IDLE_RUN, ['a', 'b']), compiled(true), { type: 'caseFinished', result: result('a', 'AC') });
    const next = beginRun({ ...before, error: 'x' }, ['b']);
    expect(next).toMatchObject({ phase: 'compiling', caseIds: ['b'], compile: null, summary: null, error: null });
    expect(next.cases).toEqual({ a: { status: 'done', result: result('a', 'AC') }, b: { status: 'queued' } });
    expect(isBusy(next)).toBe(true);
  });

  it('moves from compiling to running to done as events arrive', () => {
    let s = beginRun(IDLE_RUN, ['a', 'b']);
    s = applyRunEvent(s, compiled(true));
    expect(s.phase).toBe('running');
    s = applyRunEvent(s, { type: 'caseStarted', id: 'a' });
    expect(s.cases.a).toEqual({ status: 'running' });
    expect(runningCase(s)).toEqual({ number: 1, total: 2 });
    s = play(s, { type: 'caseFinished', result: result('a', 'WA') }, { type: 'caseStarted', id: 'b' });
    expect(runningCase(s)).toEqual({ number: 2, total: 2 });
    s = applyRunEvent(s, { type: 'finished', summary: { verdict: 'WA', passed: 0, total: 2, maxTimeMs: 1, maxMemoryKb: 1, firstFailed: 'a' } });
    expect(s.phase).toBe('done');
    expect(isBusy(s)).toBe(false);
  });

  it('marks every unfinished case as a compilation error when the build fails', () => {
    const s = play(beginRun(IDLE_RUN, ['a', 'b']), compiled(false), {
      type: 'finished',
      summary: { verdict: 'CE', passed: 0, total: 2, maxTimeMs: 0, maxMemoryKb: 0, firstFailed: null },
    });
    expect(s.phase).toBe('done');
    expect(Object.values(s.cases).map((c) => c.status === 'done' && c.result.verdict)).toEqual(['CE', 'CE']);
  });

  it('drops the badges of unfinished cases when the run fails', () => {
    const s = play(beginRun(IDLE_RUN, ['a', 'b']), compiled(true), { type: 'caseFinished', result: result('a', 'AC') }, { type: 'failed', message: 'Error: boom' });
    expect(s).toMatchObject({ phase: 'done', error: 'Error: boom' });
    expect(Object.keys(s.cases)).toEqual(['a']);
  });

  it('forgets a removed case', () => {
    expect(forgetCase(beginRun(IDLE_RUN, ['a', 'b']), 'a').cases).toEqual({ b: { status: 'queued' } });
  });
});

describe('casesToRun', () => {
  const cases = { a: { status: 'done' as const, result: result('a', 'AC') }, b: { status: 'done' as const, result: result('b', 'WA') } };

  it('runs every case, only the ones that did not pass, or one case', () => {
    expect(casesToRun(tests, cases, 'all').map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(casesToRun(tests, cases, 'failing').map((t) => t.id)).toEqual(['b', 'c']);
    expect(casesToRun(tests, cases, { caseId: 'c' }).map((t) => t.id)).toEqual(['c']);
  });

  it('reruns everything when every case passed', () => {
    const all = { ...cases, b: { status: 'done' as const, result: result('b', 'AC') }, c: { status: 'done' as const, result: result('c', 'AC') } };
    expect(casesToRun(tests, all, 'failing')).toHaveLength(3);
  });

  it('treats a case named all as a case, not as every case', () => {
    expect(casesToRun([{ id: 'all', input: '', expected: '' }, ...tests], {}, { caseId: 'all' }).map((t) => t.id)).toEqual(['all']);
  });
});

describe('compileFailure', () => {
  const compiled = (patch: Partial<CompileResult>): CompileResult => ({ ok: false, cached: false, timeMs: 100, output: '', reason: null, diagnostics: [], ...patch });

  it('says nothing when the code compiled or was never compiled', () => {
    expect(compileFailure(null)).toBeNull();
    expect(compileFailure(compiled({ ok: true, diagnostics: [{ line: 3, column: 1, severity: 'error', message: 'stale' }] }))).toBeNull();
  });

  it('names the first error, not a warning before it', () => {
    expect(compileFailure(compiled({
      reason: 'linker failed',
      diagnostics: [
        { line: 2, column: 5, severity: 'warning', message: 'unused variable' },
        { line: 7, column: 3, severity: 'error', message: "use of undeclared identifier 'x'" },
        { line: 9, column: 1, severity: 'error', message: 'expected ;' },
      ],
    }))).toBe("Line 7: use of undeclared identifier 'x'");
  });

  it('falls back to the reason when no line has an error', () => {
    expect(compileFailure(compiled({ reason: 'undefined symbol: solve()', diagnostics: [{ line: 2, column: 5, severity: 'warning', message: 'w' }] })))
      .toBe('undefined symbol: solve()');
    expect(compileFailure(compiled({}))).toBeNull();
  });
});
