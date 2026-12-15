import { describe, expect, it } from 'vitest';
import { parse } from './command';
import { SOURCE, fileRoom, fileText, hasFile, isFileName, nameProblem } from './files';
import { planCompile } from './gpp';
import { AREAS, OPTIONAL_VIEWS, VIEWS, defaultLayout, isEnabled, normalizeEnabledViews, normalizeLayout } from './layout';
import { LIMITS } from './limits';
import { FONT_SIZE, TAB_SIZES, defaultPrefs, normalizePrefs } from './prefs';
import { freshProblem } from './problem';
import { restoreProblem } from './saved-problem';
import { enclosingScopes } from './symbols';
import { visibleTabs } from './tabs';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const ALPHABET = ['a', 'b', ' ', '\t', '"', "'", '\\', '<', '>', '>>', '&&', ';', '|', '$', '(', ')', '{', '}', '#', '/', '*', '\n', '\r',
  '\x00', '\x1b', 'é', '😀', '__proto__', 'constructor', 'toString', '-o', '-D', '-Wl,', '-x', 'main.cpp', 'in1', '..', '.', '-std=c++17'];

function randomText(r: () => number, max = 60) {
  let s = '';
  const n = Math.floor(r() * max);
  for (let i = 0; i < n; i++) s += ALPHABET[Math.floor(r() * ALPHABET.length)];
  return s;
}

function randomValue(r: () => number, depth = 0): unknown {
  const pick = Math.floor(r() * (depth > 3 ? 7 : 10));
  switch (pick) {
    case 0: return null;
    case 1: return undefined;
    case 2: return r() < 0.5;
    case 3: return [0, -1, 1e308, -1e308, NaN, Infinity, 2.5, 1e9][Math.floor(r() * 8)];
    case 4: return randomText(r);
    case 5: return ['tokens', 'float', 'c++23', 'c++20', 'nope', '__proto__'][Math.floor(r() * 6)];
    case 6: return 1;
    case 7: return Array.from({ length: Math.floor(r() * 5) }, () => randomValue(r, depth + 1));
    default: {
      const o: Record<string, unknown> = {};
      const keys = ['format', 'problem', 'name', 'source', 'tests', 'files', 'id', 'input', 'expected', 'checker', 'eps', 'std',
        'time_limit_ms', 'memory_limit_mb', 'views', 'active', 'open', 'size', 'left', 'right', 'bottom', 'constructor', 'in1'];
      for (let i = Math.floor(r() * 6); i > 0; i--) o[keys[Math.floor(r() * keys.length)]] = randomValue(r, depth + 1);
      if (r() < 0.2) Object.defineProperty(o, '__proto__', { value: randomValue(r, depth + 1), enumerable: true });
      return o;
    }
  }
}

describe('fuzz: the command line parser', () => {
  it('never throws and only ever names real file names for redirects', () => {
    const r = rng(1);
    for (let i = 0; i < 20000; i++) {
      const out = parse(randomText(r));
      if ('error' in out) continue;
      for (const step of out) {
        expect(step.command.argv.length).toBeGreaterThan(0);
        if (step.command.stdout) expect(typeof step.command.stdout.file).toBe('string');
      }
    }
  });
});

describe('fuzz: g++ flags', () => {
  it('never throws, never writes over a source, and always keeps the memory limit last', () => {
    const r = rng(2);
    for (let i = 0; i < 20000; i++) {
      const argv = Array.from({ length: Math.floor(r() * 8) }, () => ALPHABET[Math.floor(r() * ALPHABET.length)]);
      const plan = planCompile('g++', argv, { memoryMb: 256, std: 'c++23', files: ['brute.cpp', 'in1'] });
      if ('error' in plan) continue;
      expect([SOURCE, 'brute.cpp']).toContain(plan.source);
      expect([SOURCE, 'brute.cpp']).not.toContain(plan.output);
      expect(isFileName(plan.output)).toBe(true);
      expect(plan.args[plan.args.length - 1]).toMatch(/^-Wl,--max-memory=\d+$/);
      expect(plan.args.filter((a) => a.startsWith('-Wl,'))).toHaveLength(2);
    }
  });
});

describe('fuzz: restoring a saved problem', () => {
  it('turns anything into either nothing or a problem within every limit', () => {
    const r = rng(3);
    const fresh = freshProblem('int main() {}\n');
    for (let i = 0; i < 20000; i++) {
      const value = r() < 0.5 ? randomValue(r) : { format: 1, problem: randomValue(r) };
      const p = restoreProblem(value, fresh);
      if (!p) continue;
      expect(typeof p.name).toBe('string');
      expect(typeof p.source).toBe('string');
      expect(p.timeLimitMs).toBeGreaterThanOrEqual(LIMITS.minTimeMs);
      expect(p.timeLimitMs).toBeLessThanOrEqual(LIMITS.maxTimeMs);
      expect(p.memoryLimitMb).toBeGreaterThanOrEqual(LIMITS.minMemoryMb);
      expect(p.memoryLimitMb).toBeLessThanOrEqual(LIMITS.maxMemoryMb);
      expect(['tokens', 'tokens_ci', 'float', 'lines', 'exact']).toContain(p.checker);
      expect(['c++20', 'c++23']).toContain(p.std);
      expect(p.tests.length).toBeGreaterThan(0);
      expect(p.tests.length).toBeLessThanOrEqual(LIMITS.maxCases);
      expect(new Set(p.tests.map((t) => t.id)).size).toBe(p.tests.length);
      for (const t of p.tests) {
        expect(t.id).toMatch(/^[\w-]{1,64}$/);
        expect(typeof t.input).toBe('string');
      }
      expect(Object.getPrototypeOf(p.files)).toBe(Object.prototype);
      expect(Object.keys(p.files).length).toBeLessThanOrEqual(LIMITS.maxFiles);
      for (const [name, text] of Object.entries(p.files)) {
        expect(isFileName(name)).toBe(true);
        expect(text.length).toBeLessThanOrEqual(LIMITS.fileChars);
      }
    }
  });

  it('ignores a saved file called __proto__ instead of changing what every file name looks up', () => {
    const files = JSON.parse('{"__proto__": "x", "constructor": "y", "in1": "2\\n"}');
    const p = restoreProblem({ format: 1, problem: { files } }, freshProblem(''))!;
    expect(Object.keys(p.files).sort()).toEqual(['constructor', 'in1']);
    expect(Object.getPrototypeOf(p.files)).toBe(Object.prototype);
    expect(hasFile(p.files, 'toString')).toBe(false);
    expect(fileText(p.files, 'constructor')).toBe('y');
  });
});

describe('size limits', () => {
  it('keeps saved files within 32 MB in all and cases within 8 MB a field', () => {
    const big = 'x'.repeat(LIMITS.fileChars + 10);
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`f${i}`, big]));
    const tests = [{ id: 'a', input: 'y'.repeat(LIMITS.caseChars + 5), expected: 'z'.repeat(LIMITS.caseChars + 5) }];
    const p = restoreProblem({ format: 1, problem: { files, tests, name: 'n'.repeat(10_000) } }, freshProblem(''))!;
    const total = Object.values(p.files).reduce((n, t) => n + t.length, 0);
    expect(total).toBe(LIMITS.totalFileChars);
    expect(Math.max(...Object.values(p.files).map((t) => t.length))).toBe(LIMITS.fileChars);
    expect(p.tests[0].input.length).toBe(LIMITS.caseChars);
    expect(p.tests[0].expected!.length).toBe(LIMITS.caseChars);
    expect(p.name.length).toBe(LIMITS.nameChars);
  });

  it('gives a file only the room the others leave', () => {
    const files = { a: 'x'.repeat(30 * 1048576), b: 'y' };
    expect(fileRoom(files, 'b')).toBe(2 * 1048576);
    expect(fileRoom(files, 'a')).toBe(LIMITS.fileChars);
    expect(fileRoom({}, 'new')).toBe(LIMITS.fileChars);
  });
});

describe('fuzz: file names', () => {
  it('only accepts short, plain names, and never an inherited one as existing', () => {
    const r = rng(4);
    for (let i = 0; i < 20000; i++) {
      const name = randomText(r, 6);
      if (isFileName(name)) expect(name).toMatch(/^[\w.+-]{1,64}$/);
      const problem = nameProblem(name, {});
      if (['toString', 'constructor', 'hasOwnProperty', 'valueOf'].includes(name)) expect(problem).toBeNull();
    }
    expect(isFileName('__proto__')).toBe(false);
    expect(visibleTabs({ open: ['toString', 'constructor'], active: 'constructor' }, {})).toEqual({ open: [], active: SOURCE });
  });
});

describe('fuzz: saved layouts', () => {
  it('always puts every turned-on view in exactly one area, with sane sizes', () => {
    const r = rng(5);
    for (let i = 0; i < 20000; i++) {
      const enabled = normalizeEnabledViews(r() < 0.5 ? Object.fromEntries(OPTIONAL_VIEWS.map((v) => [v, r() < 0.6])) : randomValue(r));
      const l = normalizeLayout(r() < 0.3 ? defaultLayout(1280) : randomValue(r), 1280, enabled);
      const all = AREAS.flatMap((id) => l[id].views);
      expect([...all].sort()).toEqual(VIEWS.filter((v) => isEnabled(enabled, v)).sort());
      for (const id of AREAS) {
        const a = l[id];
        expect(a.active === null ? a.views.length === 0 : a.views.includes(a.active)).toBe(true);
        expect(Number.isFinite(a.size)).toBe(true);
        expect(a.size).toBeGreaterThan(0);
        expect(a.size).toBeLessThanOrEqual(4000);
      }
    }
  });
});

describe('fuzz: saved editor settings', () => {
  it('always gives booleans, a whole font size in range, a known tab size and a template within the limit', () => {
    const r = rng(11);
    const defaults = defaultPrefs(14);
    const KEYS = ['autocomplete', 'autoClose', 'minimap', 'fontSize', 'tabSize', 'template'];
    for (let i = 0; i < 20000; i++) {
      const saved = r() < 0.5 ? Object.fromEntries(KEYS.filter(() => r() < 0.7).map((k) => [k, randomValue(r)])) : randomValue(r);
      const p = normalizePrefs(saved, defaults);
      expect(Object.keys(p).sort()).toEqual([...KEYS].sort());
      expect([typeof p.autocomplete, typeof p.autoClose, typeof p.minimap]).toEqual(['boolean', 'boolean', 'boolean']);
      expect(Number.isInteger(p.fontSize) && p.fontSize >= FONT_SIZE.min && p.fontSize <= FONT_SIZE.max).toBe(true);
      expect(TAB_SIZES).toContain(p.tabSize);
      expect(p.template === null || (typeof p.template === 'string' && p.template.length <= LIMITS.templateChars)).toBe(true);
    }
  });
});

describe('stress: breadcrumbs on hostile code', () => {
  const time = (fn: () => void) => {
    const t0 = performance.now();
    fn();
    return performance.now() - t0;
  };

  it('never throws on random code at random cursor positions', () => {
    const r = rng(6);
    for (let i = 0; i < 5000; i++) {
      const src = randomText(r, 200);
      expect(() => enclosingScopes(src, Math.floor(r() * (src.length + 2)))).not.toThrow();
    }
  });

  it.each([
    ['many unclosed calls', 'void f() {\n' + 'g('.repeat(100_000)],
    ['one long signature', 'int ' + 'a,'.repeat(100_000) + ') {'],
    ['parentheses then a brace', '('.repeat(50_000) + ')'.repeat(50_000) + ' {'],
    ['spaces and colons', 'x' + ' :: x'.repeat(50_000) + '() {'],
    ['deep nesting', '{'.repeat(200_000)],
    ['a long string', 'int main() { auto s = "' + 'a'.repeat(1_000_000) + '"; '],
    ['calls that never match a signature', 'a('.repeat(50_000) + ')x {'],
    ['a signature with many closing parentheses', 'f(' + ')'.repeat(100_000) + 'x {'],
    ['struct words everywhere', 'struct a '.repeat(50_000) + '( {'],
  ])('stays fast on %s', (_name, src) => {
    expect(time(() => enclosingScopes(src, src.length))).toBeLessThan(500);
  });
});
