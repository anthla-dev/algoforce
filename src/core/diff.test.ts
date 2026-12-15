import { describe, expect, it } from 'vitest';
import { diffWindow } from './diff';

const lines = (n: number) => `${Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')}\n`;

describe('diffWindow', () => {
  it('shows six lines either side of the mismatch, numbered from 1', () => {
    const d = diffWindow(lines(40), lines(40).replace('line 20\n', 'line twenty\n'), 19, 19);
    expect(d.rows.map((r) => r.expectedNo)).toEqual([14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26]);
    expect(d.rows.filter((r) => r.differs).map((r) => [r.expected, r.actual])).toEqual([['line 20', 'line twenty']]);
    expect(d.rows.findIndex((r) => r.anchor)).toBe(6);
    expect(diffWindow(lines(40), lines(40), 19, 19, 1).rows).toHaveLength(3);
  });

  it('stops at the first and last lines', () => {
    const top = diffWindow(lines(5), lines(5), 0, 0);
    expect(top.rows.map((r) => r.expectedNo)).toEqual([1, 2, 3, 4, 5]);
    expect(top.rows[0].anchor).toBe(true);
    const end = diffWindow(lines(5), lines(5), 4, 4);
    expect(end.rows.map((r) => r.actualNo)).toEqual([1, 2, 3, 4, 5]);
    expect(end.rows[4].anchor).toBe(true);
  });

  it('counts lines without the final newline, and treats Windows newlines like Unix ones', () => {
    const d = diffWindow('a\nb\n', 'a\r\nb', 1, 1);
    expect([d.expectedLines, d.actualLines]).toEqual([2, 2]);
    expect(d.rows.map((r) => [r.expected, r.actual, r.differs])).toEqual([['a', 'a', false], ['b', 'b', false]]);
  });

  it('marks lines that exist on one side only', () => {
    const d = diffWindow('a\nb\nc\n', 'a\nb\n', 2, 2);
    expect(d.rows.at(-1)).toMatchObject({ expectedNo: 3, expected: 'c', actualNo: null, actual: null, differs: true, anchor: true });
    const extra = diffWindow('a\n', 'a\nb\n', null, 1);
    expect(extra.rows.at(-1)).toMatchObject({ expectedNo: null, actual: 'b', actualNo: 2, differs: true, anchor: true });
  });

  it('lines up the two sides when the mismatch is on different lines', () => {
    const d = diffWindow('1\n2\n3\n4\n5\n', '1 2 3\n4\nx\n', 4, 2, 2);
    expect(d.rows.map((r) => [r.expectedNo, r.actualNo])).toEqual([[3, 1], [4, 2], [5, 3]]);
    expect(d.rows.map((r) => r.anchor)).toEqual([false, false, true]);
    expect(diffWindow('a\n', 'b\n', null, null).rows).toMatchObject([{ expectedNo: 1, actualNo: 1, anchor: true }]);
  });

  it('ignores trailing spaces and cuts very long lines', () => {
    expect(diffWindow('a  \n', 'a\n', 0, 0).rows[0].differs).toBe(false);
    const long = diffWindow(`${'x'.repeat(300)}\n`, 'y\n', 0, 0).rows[0].expected!;
    expect([long.length, long.endsWith('…')]).toEqual([240, true]);
    expect(diffWindow(`${'x'.repeat(240)}\n`, 'y\n', 0, 0).rows[0].expected).toBe('x'.repeat(240));
  });
});
