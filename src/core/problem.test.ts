import { describe, expect, it } from 'vitest';
import { countDiagnostics, parseDiagnostics } from './diagnostics';
import { downloadName } from './files';
import { formatBytes, formatMemory, formatTime, plural } from './format';
import { LIMITS } from './limits';
import {
  DEFAULT_SETTINGS, freshProblem, isFresh, settingsAreDefault, withCase, withCaseChanged, withDefaultSettings, withFile,
  withRenamedFile, withoutCase,
} from './problem';
import { overallVerdict } from './verdicts';

const START = 'int main() {}\n';

describe('problem changes', () => {
  it('starts fresh with one empty case and the default settings', () => {
    const p = freshProblem(START);
    expect(p.tests).toHaveLength(1);
    expect(settingsAreDefault(p)).toBe(true);
    expect(isFresh(p, START)).toBe(true);
    expect(isFresh({ ...p, name: 'A' }, START)).toBe(false);
    expect(isFresh(withFile(p, 'in1', ''), START)).toBe(false);
  });

  it('adds, edits and removes cases, up to the limit', () => {
    let p = withCase(freshProblem(START), 'x');
    p = withCaseChanged(p, 'x', { input: '5\n' });
    expect(p.tests.map((t) => [t.id, t.input])).toEqual([[p.tests[0].id, ''], ['x', '5\n']]);
    expect(withoutCase(p, 'x').tests).toHaveLength(1);
    for (let i = 0; i < 30; i++) p = withCase(p, `c${i}`);
    expect(p.tests).toHaveLength(LIMITS.maxCases);
  });

  it('writes, cuts, renames and deletes files', () => {
    let p = withFile(freshProblem(START), 'in1', 'x'.repeat(LIMITS.fileChars + 3));
    expect(p.files.in1).toHaveLength(LIMITS.fileChars);
    p = withRenamedFile(p, 'in1', 'big')!;
    expect(Object.keys(p.files)).toEqual(['big']);
    expect(withRenamedFile(p, 'big', 'main.cpp')).toBeNull();
    expect(withRenamedFile(p, 'missing', 'other')).toBeNull();
    expect(withFile(p, 'big', null).files).toEqual({});
  });

  it('resets only the limits and the output check', () => {
    const p = { ...freshProblem(START), name: 'B', timeLimitMs: 500, checker: 'exact' as const };
    expect(settingsAreDefault(p)).toBe(false);
    expect(withDefaultSettings(p)).toEqual({ ...p, ...DEFAULT_SETTINGS });
  });
});

describe('names, sizes and verdicts', () => {
  it('names the download after the problem', () => {
    expect(downloadName('B. Two Arrays')).toBe('B_Two_Arrays.cpp');
    expect(downloadName('  ')).toBe('Untitled-problem.cpp');
    expect(downloadName('')).toBe('Untitled-problem.cpp');
    expect(downloadName('!!!')).toBe('Untitled-problem.cpp');
  });

  it('formats byte limits the way the page talks about them', () => {
    expect([LIMITS.shownStdoutChars, LIMITS.shownStderrChars, LIMITS.outputBytes, LIMITS.terminalChars].map(formatBytes))
      .toEqual(['64 KB', '16 KB', '64 MB', '2 MB']);
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect([1023, 1024, 1024 * 1024 - 1, 3 * 1024 * 1024 / 2, 2 * 1024 * 1024].map(formatBytes)).toEqual(['1023 bytes', '1 KB', '1024 KB', '1.5 MB', '2 MB']);
  });

  it('shows the memory a case used in KB, or in MB from 1 MB up', () => {
    expect([undefined, 0, 512, 1023, 1024, 1536, 262144].map(formatMemory)).toEqual(['', '0 KB', '512 KB', '1023 KB', '1.0 MB', '1.5 MB', '256.0 MB']);
    expect([formatBytes(1024 * 1024), formatBytes(1024 * 1024 * 1.25 + 100)]).toEqual(['1 MB', '1.3 MB']);
    expect([formatTime(undefined), formatTime(0), formatTime(1250)]).toEqual(['', '0 ms', '1250 ms']);
    expect([plural(0, 'case'), plural(1, 'case'), plural(2, 'case')]).toEqual(['0 cases', '1 case', '2 cases']);
  });

  it('reports the first failure, then stopped, then ran, then accepted', () => {
    expect(overallVerdict(['AC', 'SKIP', 'WA', 'TLE'])).toBe('WA');
    expect(overallVerdict(['AC', 'RAN', 'SKIP'])).toBe('SKIP');
    expect(overallVerdict(['AC', 'RAN'])).toBe('RAN');
    expect(overallVerdict(['AC'])).toBe('AC');
  });
});

describe('compiler diagnostics', () => {
  it('keeps errors and warnings about main.cpp with their lines', () => {
    const log = [
      "main.cpp:3:9: error: cannot initialize a variable of type 'int' with an lvalue of type 'const char[2]'",
      '    3 |     int x = "a";',
      "/work/main.cpp:5:1: warning: unused variable 'y' [-Wunused-variable]",
      "In file included from main.cpp:1:",
      "brute.cpp:2:1: error: not ours",
      "main.cpp:7: fatal error: too many errors emitted",
    ].join('\n');
    const d = parseDiagnostics(log);
    expect(d.map((x) => [x.line, x.column, x.severity])).toEqual([[3, 9, 'error'], [5, 1, 'warning'], [7, 1, 'error']]);
    expect(countDiagnostics(d)).toEqual({ errors: 2, warnings: 1 });
  });
});
