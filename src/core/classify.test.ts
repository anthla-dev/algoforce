import { describe, expect, it } from 'vitest';
import { classify, type ObservedRun } from './classify';
import type { Trap } from './protocol';

const run = (patch: Partial<ObservedRun> = {}): ObservedRun => ({
  exit: 0, trap: null, wallMs: 10, memoryKb: 1024, timedOut: false, stderr: '', error: null, ...patch,
});
const trap = (kind: Trap['kind'], message = ''): Trap => ({ kind, message });
const judge = (patch: Partial<ObservedRun>, timeLimitMs = 1000, memoryLimitMb = 256) => classify(run(patch), timeLimitMs, memoryLimitMb);

describe('classify', () => {
  it('leaves a clean run to the output check', () => {
    expect(judge({})).toBeNull();
    expect(judge({ wallMs: 2000, memoryKb: 256 * 1024, stderr: 'warning: something\n' })).toBeNull();
  });

  it('skips a cancelled case and reports any other failure to run as an internal error', () => {
    expect(judge({ error: 'cancelled', timedOut: true })).toEqual({ verdict: 'SKIP', reason: 'cancelled' });
    expect(judge({ error: 'the program did not start within 30 s', timedOut: true })).toEqual({ verdict: 'IE', reason: 'the program did not start within 30 s' });
  });

  it('gives a time limit of twice the problem’s, and only past it', () => {
    expect(judge({ timedOut: true, wallMs: 2600 })).toEqual({ verdict: 'TLE', reason: 'stopped after 2600 ms; the limit is 2000 ms (1000 ms × 2 for WebAssembly)' });
    expect(judge({ wallMs: 2001 })).toEqual({ verdict: 'TLE', reason: 'wall time 2001 ms exceeds 2000 ms (1000 ms × 2 for WebAssembly)' });
    expect(judge({ wallMs: 2000 })).toBeNull();
    expect(judge({ wallMs: 301 }, 150)?.verdict).toBe('TLE');
  });

  it('reports too much output', () => {
    expect(judge({ trap: trap('OLE'), exit: 1 })).toEqual({ verdict: 'OLE', reason: 'output exceeded 64 MB' });
  });

  it('gives a memory limit only past the limit', () => {
    expect(judge({ memoryKb: 64 * 1024 + 1 }, 1000, 64)).toEqual({ verdict: 'MLE', reason: 'memory 64.0 MB exceeds 64 MB' });
    expect(judge({ memoryKb: 64 * 1024 }, 1000, 64)).toBeNull();
  });

  it('treats a crash from a failed allocation as a memory limit, but not a clean exit that printed the same words', () => {
    const stderr = "terminate called after throwing an instance of 'std::bad_alloc'\n  what():  std::bad_alloc\n";
    expect(judge({ stderr, trap: trap('SIGABRT') })).toEqual({ verdict: 'MLE', reason: 'bad_alloc (allocation failed at the memory limit)' });
    expect(judge({ stderr: 'requested allocation size exceeds maximum\n', exit: 1 })?.verdict).toBe('MLE');
    expect(judge({ stderr: 'allocation-size-too-big\n', trap: trap('SIGSEGV') })?.verdict).toBe('MLE');
    expect(judge({ stderr })).toBeNull();
  });

  it('treats an abort within 5% of the memory limit as a memory limit', () => {
    expect(judge({ trap: trap('SIGABRT'), memoryKb: 0.95 * 100 * 1024 }, 1000, 100)).toEqual({
      verdict: 'MLE', reason: 'aborted at 95.0 MB, within 5% of the 100 MB limit (likely an allocation failure)',
    });
    expect(judge({ trap: trap('SIGABRT'), memoryKb: 0.94 * 100 * 1024 }, 1000, 100)).toEqual({
      verdict: 'RE', reason: 'trapped with SIGABRT (aborted: failed assert, abort(), or a library check)',
    });
    expect(judge({ trap: trap('SIGSEGV'), memoryKb: 0.99 * 100 * 1024 }, 1000, 100)?.verdict).toBe('RE');
  });

  it('explains stack overflows with the stack the memory limit gives', () => {
    expect(judge({ trap: trap('STACK_OVERFLOW') }, 1000, 256)?.reason).toBe(
      'stack overflow: the program needed more than its 64 MB stack; move large arrays out of recursive functions or make them global',
    );
    expect(judge({ trap: trap('STACK_OVERFLOW') }, 1000, 64)?.reason).toContain('its 16 MB stack');
    expect(judge({ trap: trap('STACK') })).toEqual({
      verdict: 'RE', reason: 'browser stack limit: recursion is too deep for the browser (native GCC allows far deeper); try an iterative version',
    });
  });

  it('names each crash with a hint', () => {
    expect(judge({ trap: trap('SIGSEGV') })).toEqual({ verdict: 'RE', reason: 'trapped with SIGSEGV (out-of-bounds memory access, null pointer, or overflowing a fixed-size array)' });
    expect(judge({ trap: trap('SIGFPE') })).toEqual({ verdict: 'RE', reason: 'trapped with SIGFPE (arithmetic error, e.g. integer division by zero)' });
    expect(judge({ trap: trap('ERROR', 'unreachable executed') })).toEqual({ verdict: 'RE', reason: 'unreachable executed' });
  });

  it('reports a non-zero exit code with the last line the program wrote to stderr', () => {
    expect(judge({ exit: 3 })).toEqual({ verdict: 'RE', reason: 'exit code 3' });
    expect(judge({ exit: 1, stderr: 'first\n  Assertion `n > 0` failed.  \n\n' })).toEqual({ verdict: 'RE', reason: 'exit code 1: Assertion `n > 0` failed.' });
    expect(judge({ exit: 1, stderr: 'x'.repeat(300) })?.reason).toBe(`exit code 1: ${'x'.repeat(200)}`);
  });

  it('checks in a fixed order: cancelled, internal error, time, output, memory, then crashes', () => {
    const everything = { timedOut: true, wallMs: 5000, trap: trap('OLE'), memoryKb: 10 * 1024 * 1024, exit: 1 };
    expect(judge({ ...everything, error: 'cancelled' })?.verdict).toBe('SKIP');
    expect(judge({ ...everything, error: 'worker crashed' })?.verdict).toBe('IE');
    expect(judge(everything)?.verdict).toBe('TLE');
    expect(judge({ ...everything, timedOut: false, wallMs: 10 })?.verdict).toBe('OLE');
    expect(judge({ ...everything, timedOut: false, wallMs: 10, trap: trap('SIGSEGV') })?.verdict).toBe('MLE');
    expect(judge({ exit: 1, trap: trap('SIGSEGV') })?.reason).toContain('SIGSEGV');
  });
});
