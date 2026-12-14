import { fileRoom, hasFile, nameProblem, type Files } from './files';
import { LIMITS } from './limits';

export type Standard = 'c++20' | 'c++23';
export type Checker = 'tokens' | 'tokens_ci' | 'float' | 'lines' | 'exact';

export const STANDARDS: readonly { id: Standard; label: string }[] = [
  { id: 'c++23', label: 'C++23' },
  { id: 'c++20', label: 'C++20' },
];

export const CHECKERS: readonly { id: Checker; label: string }[] = [
  { id: 'tokens', label: 'Tokens (whitespace ignored)' },
  { id: 'tokens_ci', label: 'Tokens, ignore case' },
  { id: 'float', label: 'Numbers with tolerance' },
  { id: 'lines', label: 'Lines, ignore trailing spaces' },
  { id: 'exact', label: 'Exact' },
];

export const isStandard = (value: unknown): value is Standard => STANDARDS.some((s) => s.id === value);
export const isChecker = (value: unknown): value is Checker => CHECKERS.some((c) => c.id === value);
export const standardLabel = (std: Standard) => STANDARDS.find((s) => s.id === std)?.label ?? std;

export interface TestCase {
  id: string;
  input: string;
  expected: string | null;
}

export interface ProblemSettings {
  timeLimitMs: number;
  memoryLimitMb: number;
  checker: Checker;
  eps: number;
}

export interface Problem extends ProblemSettings {
  name: string;
  std: Standard;
  source: string;
  tests: TestCase[];
  files: Files;
}

export const DEFAULT_SETTINGS: ProblemSettings = { timeLimitMs: 2000, memoryLimitMb: 256, checker: 'tokens', eps: 1e-6 };
export const DEFAULT_STANDARD: Standard = 'c++23';

const SETTING_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof ProblemSettings)[];

export const newCaseId = () => Math.random().toString(36).slice(2, 14);

const emptyCase = (id = newCaseId()): TestCase => ({ id, input: '', expected: '' });

export const freshProblem = (source: string): Problem => ({
  name: '',
  ...DEFAULT_SETTINGS,
  std: DEFAULT_STANDARD,
  files: {},
  source,
  tests: [emptyCase()],
});

export const isFresh = (p: Problem, startingCode: string) =>
  p.source === startingCode && !p.name.trim() && p.tests.every((t) => !t.input && !t.expected) && !Object.keys(p.files).length;

export const settingsAreDefault = (p: Problem) => SETTING_KEYS.every((k) => p[k] === DEFAULT_SETTINGS[k]);

export const withDefaultSettings = (p: Problem): Problem => ({ ...p, ...DEFAULT_SETTINGS });

export function withFile(p: Problem, name: string, text: string | null): Problem {
  const files = { ...p.files };
  if (text === null) delete files[name];
  else {
    const room = fileRoom(files, name);
    files[name] = text.length > room ? text.slice(0, room) : text;
  }
  return { ...p, files };
}

export function withRenamedFile(p: Problem, from: string, to: string): Problem | null {
  if (!hasFile(p.files, from) || nameProblem(to, p.files, from)) return null;
  return { ...p, files: Object.fromEntries(Object.entries(p.files).map(([n, text]) => [n === from ? to : n, text])) };
}

export const withCase = (p: Problem, id: string): Problem =>
  p.tests.length >= LIMITS.maxCases ? p : { ...p, tests: [...p.tests, emptyCase(id)] };

export const withCaseChanged = (p: Problem, id: string, patch: Partial<Omit<TestCase, 'id'>>): Problem =>
  ({ ...p, tests: p.tests.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

export const withoutCase = (p: Problem, id: string): Problem => ({ ...p, tests: p.tests.filter((t) => t.id !== id) });
