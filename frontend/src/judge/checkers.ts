// Port of backend/app/checkers.py: same modes, same messages.
import type { Checker } from '../types';

export interface CheckResult { ok: boolean; message: string; expectedLine: number | null; actualLine: number | null }

const ok = (message: string): CheckResult => ({ ok: true, message, expectedLine: null, actualLine: null });
const fail = (message: string, expectedLine: number | null, actualLine: number | null): CheckResult =>
  ({ ok: false, message, expectedLine, actualLine });

export const normalize = (t: string) => t.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
const short = (s: string, n = 60) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`);
const g3 = (x: number) => (Number.isFinite(x) ? String(Number(x.toPrecision(3))) : String(x));
const words = (s: string) => s.split(/[ \t\n\r\f\v]+/).filter(Boolean).join(' ');
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function ordinal(n: number): string {
  const r = n % 100;
  const suffix = r >= 10 && r <= 20 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}

function* tokens(text: string): Generator<[string, number]> {
  const re = /[^ \t\n\r\f\v]+/g;
  // `nl` is the next newline not yet counted. Caching it keeps this linear: re-searching from
  // each token would rescan a long line once per token (quadratic for one-line outputs).
  let line = 0, nl = text.indexOf('\n'), m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    while (nl !== -1 && nl < m.index) { line++; nl = text.indexOf('\n', nl + 1); }
    yield [m[0], line];
  }
}

function sameNumber(exp: string, act: string, eps: number): [boolean, number] {
  const e = Number(exp), a = Number(act);
  if (!Number.isFinite(e) || !Number.isFinite(a)) return [e === a, Infinity];
  const diff = Math.abs(a - e);
  return [diff <= eps + 1e-15 || diff <= eps * Math.abs(e) + 1e-15, diff];
}

function checkTokens(expected: string, actual: string, mode: Checker, eps: number): CheckResult {
  const E = tokens(expected), A = tokens(actual);
  let count = 0;
  for (;;) {
    const e = E.next(), a = A.next();
    const ev = e.done ? null : e.value, av = a.done ? null : a.value;
    if (!ev && !av) return ok(`${count} token${count !== 1 ? 's' : ''} match`);
    count++;
    if (!ev) return fail(`extra output: expected ${count - 1} tokens, found more (next: '${short(av![0])}')`, null, av![1]);
    if (!av) return fail(`output ended early: expected token ${count} '${short(ev[0])}'`, ev[1], null);
    const [et, at] = [ev[0], av[0]];
    let same: boolean;
    if (mode === 'tokens_ci') same = et.toLowerCase() === at.toLowerCase();
    else if (mode === 'float' && NUMBER.test(et) && NUMBER.test(at)) {
      const [s, diff] = sameNumber(et, at, eps);
      if (!s) return fail(`${ordinal(count)} number differs: expected ${short(et)}, found ${short(at)} (error ${g3(diff)} > ${g3(eps)})`, ev[1], av[1]);
      same = s;
    } else same = et === at;
    if (!same) return fail(`${ordinal(count)} token differs: expected '${short(et)}', found '${short(at)}'`, ev[1], av[1]);
  }
}

function checkLines(expected: string, actual: string, strip: boolean): CheckResult {
  let el = expected.split('\n'), al = actual.split('\n');
  if (strip) {
    el = el.map((x) => x.trimEnd());
    al = al.map((x) => x.trimEnd());
    while (el.length && el[el.length - 1] === '') el.pop();
    while (al.length && al[al.length - 1] === '') al.pop();
  }
  for (let i = 0; i < Math.min(el.length, al.length); i++) {
    if (el[i] !== al[i]) {
      const hint = words(el[i]) === words(al[i]) ? ' (whitespace differs)' : '';
      return fail(`line ${i + 1} differs${hint}: expected '${short(el[i])}', found '${short(al[i])}'`, i, i);
    }
  }
  if (el.length !== al.length) {
    const i = Math.min(el.length, al.length);
    return fail(`expected ${el.length} lines, found ${al.length}`, i, i);
  }
  return ok(`${el.length} line${el.length !== 1 ? 's' : ''} match`);
}

export function check(mode: Checker, expected: string, actual: string, eps = 1e-6): CheckResult {
  expected = normalize(expected);
  actual = normalize(actual);
  if (mode === 'tokens' || mode === 'tokens_ci' || mode === 'float') return checkTokens(expected, actual, mode, eps);
  if (mode === 'lines') return checkLines(expected, actual, true);
  if (expected === actual) return ok('outputs are identical');
  return checkLines(expected, actual, false);
}
