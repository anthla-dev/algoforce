import { describe, expect, it } from 'vitest';
import { check } from './checkers';
import { diffWindow } from './diff';

describe('checkers', () => {
  it('tokens ignore whitespace layout', () => {
    expect(check('tokens', '1 2\n3\n', '1\n2 3').ok).toBe(true);
    expect(check('tokens', '1 2 3\n', '  1   2\t3  \n\n\n').ok).toBe(true);
    expect(check('tokens', 'a\r\nb\r\n', 'a\nb\n').ok).toBe(true);
  });
  it('tokens mismatch reports position and line', () => {
    const r = check('tokens', '1 2\n3 4\n', '1 2\n3 5\n');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('4th token');
    expect(r.message).toContain("'4'");
    expect(r.message).toContain("'5'");
    expect([r.expectedLine, r.actualLine]).toEqual([1, 1]);
  });
  it('tokens extra and missing', () => {
    expect(check('tokens', '1', '1 2').message).toContain('extra output');
    expect(check('tokens', '1 2', '1').message).toContain('ended early');
    expect(check('tokens', '', '').ok).toBe(true);
    expect(check('tokens', '', 'x').ok).toBe(false);
  });
  it('tokens case insensitive', () => {
    expect(check('tokens_ci', 'YES\nNo', 'yes\nNO').ok).toBe(true);
    expect(check('tokens', 'YES', 'yes').ok).toBe(false);
  });
  it('float absolute or relative', () => {
    expect(check('float', '0.3333333', '0.33333335', 1e-6).ok).toBe(true);
    expect(check('float', '1000000.0', '1000000.5', 1e-6).ok).toBe(true);
    expect(check('float', '1.0', '1.00001', 1e-6).ok).toBe(false);
    expect(check('float', '2 abc', '2.0000001 abc', 1e-6).ok).toBe(true);
    expect(check('float', 'abc', 'abd', 1e-6).ok).toBe(false);
    expect(check('float', '1.5', '1.6', 1e-6).message).toContain('number differs');
  });
  it('lines mode', () => {
    expect(check('lines', 'a b\nc\n', 'a b  \nc\n\n').ok).toBe(true);
    const r = check('lines', 'a b\nc\n', 'a  b\nc\n');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('whitespace differs');
    expect(check('lines', 'a\nb\n', 'a\n').ok).toBe(false);
  });
  it('exact mode', () => {
    expect(check('exact', 'a\nb\n', 'a\r\nb\r\n').ok).toBe(true);
    expect(check('exact', 'a\nb\n', 'a\nb').ok).toBe(false);
    expect(check('exact', 'a \n', 'a\n').ok).toBe(false);
  });
  it('tokens report the right line after blank lines and long lines', () => {
    const r = check('tokens', '1 2\n\n\n3 4 5\n6\n', '1 2\n\n\n3 4 5\n7\n');
    expect([r.expectedLine, r.actualLine]).toEqual([4, 4]);
    const r2 = check('tokens', 'a\nb c d e f\ng', 'a b c d e f\nh');
    expect([r2.expectedLine, r2.actualLine]).toEqual([2, 1]);
  });
  it('tokens stay linear on one very long line', () => {
    const line = `${Array.from({ length: 200_000 }, (_, i) => i).join(' ')}\n`;
    const t = performance.now();
    expect(check('tokens', line, line).ok).toBe(true);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('says which token differs, and how many matched', () => {
    const nth = (n: number) => check('tokens', [...Array(n).keys()].join(' '), [...[...Array(n - 1).keys()], 'x'].join(' ')).message;
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111, 112].map((n) => nth(n).split(' ')[0]))
      .toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']);
    expect(nth(3)).toBe("3rd token differs: expected '2', found 'x'");
    expect([check('tokens', '', '').message, check('tokens', '7', '7').message, check('tokens', '7 8 9', '7 8 9').message])
      .toEqual(['0 tokens match', '1 token match', '3 tokens match']);
    expect(check('tokens', '1', '1 2').message).toBe("extra output: expected 1 tokens, found more (next: '2')");
    expect(check('tokens', '1 2', '1').message).toBe("output ended early: expected token 2 '2'");
  });

  it('shortens long tokens and lines in messages to 60 characters', () => {
    expect(check('tokens', 'a'.repeat(60), 'b').message).toBe(`1st token differs: expected '${'a'.repeat(60)}', found 'b'`);
    expect(check('tokens', 'a'.repeat(61), 'b').message).toBe(`1st token differs: expected '${'a'.repeat(59)}…', found 'b'`);
    expect(check('lines', 'c'.repeat(80), 'd').message).toBe(`line 1 differs: expected '${'c'.repeat(59)}…', found 'd'`);
  });

  it('accepts a number exactly at the tolerance and explains one past it', () => {
    expect(check('float', '0', '0.000001', 1e-6).ok).toBe(true);
    expect(check('float', '0', '0.0000011', 1e-6).ok).toBe(false);
    expect(check('float', '1000000', '1000001', 1e-6).ok).toBe(true);
    expect(check('float', '1000000', '1000001.5', 1e-6).ok).toBe(false);
    expect(check('float', '1', '1.0000005').ok).toBe(true);
    expect(check('float', '1', '1.00001').ok).toBe(false);
    expect(check('float', '1 2.5', '1 2.6', 1e-6).message).toBe('2nd number differs: expected 2.5, found 2.6 (error 0.1 > 0.000001)');
  });

  it('fails a number too big for a double against an ordinary one, and compares inf or nan as words', () => {
    const r = check('float', '1e999', '1');
    expect([r.ok, r.message]).toEqual([false, '1st number differs: expected 1e999, found 1 (error Infinity > 0.000001)']);
    expect(check('float', 'inf nan', 'inf nan').ok).toBe(true);
    expect(check('float', 'nan', 'NaN').ok).toBe(false);
    expect(check('float', 'inf', '1e999').ok).toBe(false);
  });

  it('names the line that differs in lines and exact mode', () => {
    const r = check('lines', 'a\nb\nc\n', 'a\nx\nc\n');
    expect([r.message, r.expectedLine, r.actualLine]).toEqual(["line 2 differs: expected 'b', found 'x'", 1, 1]);
    const missing = check('lines', 'a\nb\n', 'a\n');
    expect([missing.message, missing.expectedLine, missing.actualLine]).toEqual(['expected 2 lines, found 1', 1, 1]);
    expect([check('lines', 'a\n', 'a').message, check('lines', 'a\nb', 'a\nb\n').message]).toEqual(['1 line match', '2 lines match']);
    expect(check('exact', 'a\n', 'a\n').message).toBe('outputs are identical');
    expect(check('exact', 'a \nb', 'a\nb').message).toBe("line 1 differs (whitespace differs): expected 'a ', found 'a'");
  });

  it('diff window marks the mismatch', () => {
    const exp = `${Array.from({ length: 100 }, (_, i) => i).join('\n')}\n`;
    const act = exp.replace('\n50\n', '\n51\n');
    const r = check('tokens', exp, act);
    const d = diffWindow(exp, act, r.expectedLine, r.actualLine);
    const anchor = d.rows.find((x) => x.anchor)!;
    expect([anchor.expected, anchor.actual, anchor.differs]).toEqual(['50', '51', true]);
    expect(d.rows).toHaveLength(13);
  });
});
