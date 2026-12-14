import { describe, expect, it } from 'vitest';
import { LIMITS } from './limits';
import { freshProblem, type Problem } from './problem';
import { pickNewer, restoreProblem, toSaved } from './saved-problem';

const fresh = freshProblem('int main() {}\n');

const saved = (problem: Record<string, unknown>) => ({ format: 1, problem });

const problem: Problem = {
  name: 'B. Two Arrays',
  timeLimitMs: 1500,
  memoryLimitMb: 512,
  checker: 'float',
  eps: 1e-9,
  std: 'c++20',
  source: '#include <cstdio>\nint main() { puts("1"); }\n',
  tests: [
    { id: 'a', input: '3\n1 2 3\n', expected: '6\n' },
    { id: 'b', input: '0\n', expected: null },
  ],
  files: { in1: '5\n1 2 3 4 5\n', 'out.txt': '' },
};

describe('restoreProblem', () => {
  it('reads a problem saved in format 1', () => {
    const stored = {
      name: 'B. Two Arrays',
      time_limit_ms: 1500,
      memory_limit_mb: 512,
      checker: 'float',
      eps: 1e-9,
      std: 'c++20',
      source: problem.source,
      tests: problem.tests,
      files: problem.files,
    };
    expect(restoreProblem(saved(stored), fresh)).toEqual(problem);
  });

  it('writes format 1 and reads back what it wrote', () => {
    const record = toSaved(problem, 42);
    expect(record).toMatchObject({ format: 1, savedAt: 42, problem: { time_limit_ms: 1500, memory_limit_mb: 512 } });
    expect(restoreProblem(JSON.parse(JSON.stringify(record)), fresh)).toEqual(problem);
  });

  it('ignores missing, foreign or older data', () => {
    expect(restoreProblem(undefined, fresh)).toBeNull();
    expect(restoreProblem('text', fresh)).toBeNull();
    expect(restoreProblem({ problem: { source: 'x' } }, fresh)).toBeNull();
    expect(restoreProblem({ format: 2, problem: { source: 'x' } }, fresh)).toBeNull();
    expect(restoreProblem({ format: 1, problem: [] }, fresh)).toBeNull();
  });

  it('falls back to defaults for damaged fields', () => {
    const p = restoreProblem(saved({ name: 7, time_limit_ms: 'fast', memory_limit_mb: NaN, checker: 'toString', eps: null, std: 'toString', source: 1, tests: 'none' }), fresh)!;
    expect({ ...p, tests: [] }).toEqual({ ...fresh, tests: [] });
    expect(p.tests).toEqual(fresh.tests);
  });

  it('keeps only valid terminal files', () => {
    const files = { in1: '1\n', 'a/b': 'x', '..': 'y', big: 'z'.repeat(5 * 1024 * 1024), num: 5 };
    const p = restoreProblem(saved({ source: '', tests: [], files }), fresh)!;
    expect(Object.keys(p.files)).toEqual(['in1', 'big']);
    expect(p.files.big.length).toBe(4 * 1024 * 1024);
    expect(restoreProblem(saved({ source: '', tests: [] }), fresh)!.files).toEqual({});
  });

  it('defaults to C++23 when the standard is missing or unknown', () => {
    expect(restoreProblem(saved({ source: '', tests: [] }), fresh)!.std).toBe('c++23');
    expect(restoreProblem(saved({ std: 'c++98', source: '', tests: [] }), fresh)!.std).toBe('c++23');
  });

  it('keeps limits inside the allowed range', () => {
    const p = restoreProblem(saved({ time_limit_ms: 1e9, memory_limit_mb: 1, eps: 5, source: '', tests: [] }), fresh)!;
    expect(p.timeLimitMs).toBe(LIMITS.maxTimeMs);
    expect(p.memoryLimitMb).toBe(LIMITS.minMemoryMb);
    expect(p.eps).toBe(1);
    expect(p.source).toBe('');
  });

  it('repairs test cases', () => {
    const tests = [
      { id: 'a', input: '1', expected: '1' },
      { id: 'a', input: '2', expected: 2 },
      { input: '3', expected: '3' },
      { id: 'd', expected: '4' },
      null,
    ];
    const p = restoreProblem(saved({ source: '', tests }), fresh)!;
    expect(p.tests.map((t) => [t.input, t.expected])).toEqual([['1', '1'], ['2', null], ['3', '3']]);
    expect(new Set(p.tests.map((t) => t.id)).size).toBe(3);
    expect(p.tests.every((t) => typeof t.id === 'string' && t.id.length > 0)).toBe(true);
  });

  it(`keeps at most ${LIMITS.maxCases} cases`, () => {
    const tests = Array.from({ length: LIMITS.maxCases + 5 }, (_, i) => ({ id: `c${i}`, input: String(i), expected: '' }));
    const p = restoreProblem(saved({ source: '', tests }), fresh)!;
    expect(p.tests).toHaveLength(LIMITS.maxCases);
    expect(p.tests[0].id).toBe('c0');
  });
});

describe('pickNewer', () => {
  it('uses the backup only when it is newer than the stored copy', () => {
    const stored = { format: 1, savedAt: 100, problem: {} };
    expect(pickNewer(stored, undefined)).toEqual({ saved: stored, fromBackup: false });
    expect(pickNewer(stored, { format: 1, savedAt: 50, problem: {} })).toEqual({ saved: stored, fromBackup: false });
    const newer = { format: 1, savedAt: 200, problem: {} };
    expect(pickNewer(stored, newer)).toEqual({ saved: newer, fromBackup: true });
    expect(pickNewer({ format: 1, problem: {} }, newer)).toEqual({ saved: newer, fromBackup: true });
    expect(pickNewer(undefined, newer)).toEqual({ saved: newer, fromBackup: true });
  });
});
