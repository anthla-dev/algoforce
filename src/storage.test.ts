import { describe, expect, it } from 'vitest';
import { freshProblem } from './api';
import { LIMITS } from './judge/limits';
import { restoreProblem } from './storage';

const fresh = freshProblem('int main() {}\n');

const saved = (problem: Record<string, unknown>) => ({ format: 1, problem });

describe('restoreProblem', () => {
  it('returns a saved problem unchanged', () => {
    const problem = {
      name: 'B. Two Arrays',
      time_limit_ms: 1500,
      memory_limit_mb: 512,
      checker: 'float',
      eps: 1e-9,
      std: 'c++20',
      source: '#include <cstdio>\nint main() { puts("1"); }\n',
      tests: [
        { id: 'a', input: '3\n1 2 3\n', expected: '6\n' },
        { id: 'b', input: '0\n', expected: null },
      ],
    };
    expect(restoreProblem(saved(problem), fresh)).toEqual(problem);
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

  it('defaults to C++23 when the standard is missing or unknown', () => {
    expect(restoreProblem(saved({ source: '', tests: [] }), fresh)!.std).toBe('c++23');
    expect(restoreProblem(saved({ std: 'c++98', source: '', tests: [] }), fresh)!.std).toBe('c++23');
  });

  it('keeps limits inside the allowed range', () => {
    const p = restoreProblem(saved({ time_limit_ms: 1e9, memory_limit_mb: 1, eps: 5, source: '', tests: [] }), fresh)!;
    expect(p.time_limit_ms).toBe(LIMITS.maxTimeMs);
    expect(p.memory_limit_mb).toBe(LIMITS.minMemoryMb);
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
