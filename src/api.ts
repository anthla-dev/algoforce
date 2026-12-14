import type { Problem, RunEvent, Standard } from './core/types';
import { cancelRun, startRun, subscribeRun, type RunRequest } from './services/judge';

export type { RunRequest };

declare const __CLANG_VERSION__: string;

export const CLANG = `Clang ${__CLANG_VERSION__.split('.')[0]}`;

export const STANDARDS: { id: Standard; label: string }[] = [
  { id: 'c++23', label: 'C++23' },
  { id: 'c++20', label: 'C++20' },
];

export const DEFAULT_STANDARD: Standard = 'c++23';

export const standardLabel = (std: Standard) => STANDARDS.find((s) => s.id === std)?.label ?? std;

export const languageName = (std: Standard) => `${standardLabel(std)} (${CLANG}, in your browser)`;

export const newCaseId = () => Math.random().toString(36).slice(2, 14);

export const freshProblem = (source: string): Problem => ({
  name: '',
  time_limit_ms: 2000,
  memory_limit_mb: 256,
  checker: 'tokens',
  eps: 1e-6,
  std: DEFAULT_STANDARD,
  files: {},
  source,
  tests: [{ id: newCaseId(), input: '', expected: '' }],
});

export const isFresh = (p: Problem, startingCode: string) =>
  p.source === startingCode && !p.name.trim() && p.tests.every((t) => !t.input && !t.expected) && !Object.keys(p.files).length;

export const api = {
  startRun: async (body: RunRequest) => ({
    run_id: startRun({ ...body, tests: body.tests.map((t) => ({ ...t, expected: t.expected?.trim() ? t.expected : null })) }),
  }),
  cancelRun: async (id: string) => { cancelRun(id); return { ok: true }; },
};

export const streamRun = (runId: string, onEvent: (ev: RunEvent) => void) => subscribeRun(runId, onEvent);
