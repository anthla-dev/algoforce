import type { Language, Problem, RunEvent } from './types';
import { cancelRun, startRun, subscribeRun, type RunRequest } from './judge/runner';

export type { RunRequest };

export const CPP: Language = { id: 'cpp20', name: 'C++20 (Clang, in your browser)', monaco: 'cpp' };

export const newCaseId = () => Math.random().toString(36).slice(2, 14);

export const freshProblem = (source: string): Problem => ({
  name: '',
  time_limit_ms: 2000,
  memory_limit_mb: 256,
  checker: 'tokens',
  eps: 1e-6,
  source,
  tests: [{ id: newCaseId(), input: '', expected: '' }],
});

export const isFresh = (p: Problem, startingCode: string) =>
  p.source === startingCode && !p.name.trim() && p.tests.every((t) => !t.input && !t.expected);

export const api = {
  startRun: async (body: RunRequest) => ({
    run_id: startRun({ ...body, tests: body.tests.map((t) => ({ ...t, expected: t.expected?.trim() ? t.expected : null })) }),
  }),
  cancelRun: async (id: string) => { cancelRun(id); return { ok: true }; },
};

export const streamRun = (runId: string, onEvent: (ev: RunEvent) => void) => subscribeRun(runId, onEvent);
