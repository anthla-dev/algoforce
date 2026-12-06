// Port of backend/app/diff.py: a window of rows around the first mismatch.
import type { DiffRow } from '../types';
import { normalize } from './checkers';

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);

export function diffWindow(expected: string, actual: string, expLine: number | null, actLine: number | null,
  context = 6, maxLen = 240) {
  const el = normalize(expected).split('\n'), al = normalize(actual).split('\n');
  if (el.length && el[el.length - 1] === '') el.pop();
  if (al.length && al[al.length - 1] === '') al.pop();
  const e0 = expLine ?? actLine ?? 0, a0 = actLine ?? e0;
  const rows: DiffRow[] = [];
  for (let k = -context; k <= context; k++) {
    const ei = e0 + k, ai = a0 + k;
    if (ei < 0 && ai < 0) continue;
    const e = ei >= 0 && ei < el.length ? el[ei] : null;
    const a = ai >= 0 && ai < al.length ? al[ai] : null;
    if (e === null && a === null) continue;
    rows.push({
      exp_no: e !== null ? ei + 1 : null, exp: e !== null ? clip(e, maxLen) : null,
      act_no: a !== null ? ai + 1 : null, act: a !== null ? clip(a, maxLen) : null,
      differs: (e ?? '').trimEnd() !== (a ?? '').trimEnd() || (e === null) !== (a === null),
      anchor: k === 0,
    });
  }
  return { rows, expected_lines: el.length, actual_lines: al.length };
}
