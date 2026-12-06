// Port of backend/tests/test_checkers.py, to show the TypeScript checkers behave identically.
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
    // 200,000 numbers on one line took ~2.9 s before the next-newline position was cached.
    const line = `${Array.from({ length: 200_000 }, (_, i) => i).join(' ')}\n`;
    const t = performance.now();
    expect(check('tokens', line, line).ok).toBe(true);
    expect(performance.now() - t).toBeLessThan(1000);
  });
  it('diff window marks the mismatch', () => {
    const exp = `${Array.from({ length: 100 }, (_, i) => i).join('\n')}\n`;
    const act = exp.replace('\n50\n', '\n51\n');
    const r = check('tokens', exp, act);
    const d = diffWindow(exp, act, r.expectedLine, r.actualLine);
    const anchor = d.rows.find((x) => x.anchor)!;
    expect([anchor.exp, anchor.act, anchor.differs]).toEqual(['50', '51', true]);
    expect(d.rows).toHaveLength(13);
  });
});
