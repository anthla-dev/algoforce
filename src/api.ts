import type { Language, Problem, ProblemSummary, RunEvent } from './types';
import * as store from './storage';
import { cancelRun, startRun, subscribeRun, type RunRequest } from './judge/runner';

export type { RunRequest };
export type ProblemPatch = Partial<Omit<Problem, 'id'>>;

const TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    return 0;
}
`;

const CPP: Language = { id: 'cpp20', name: 'C++20 (Clang, in your browser)', monaco: 'cpp', template: TEMPLATE };

async function defaults(): Promise<Omit<Problem, 'id'>> {
  const s = await store.getSettings();
  const template = s[`template:${CPP.id}`];
  return {
    name: 'Untitled', url: null, grp: null, time_limit_ms: 2000, memory_limit_mb: 256, checker: 'tokens', eps: 1e-6,
    language: CPP.id, source: typeof template === 'string' ? template : TEMPLATE, interactive: false,
    tests: [{ id: '', input: '', expected: '' }],
  };
}

export const api = {
  languages: async (): Promise<Language[]> => [CPP],
  problems: (): Promise<ProblemSummary[]> => store.listProblems(),
  problem: (id: number) => store.getProblem(id),
  createProblem: async (body: ProblemPatch = {}) => {
    const base = await defaults();
    const tests = body.tests?.length ? body.tests : base.tests;
    return store.createProblem({ ...base, ...body, tests });
  },
  saveProblem: (id: number, body: ProblemPatch) => store.updateProblem(id, body),
  deleteProblem: (id: number) => store.deleteProblem(id),
  settings: () => store.getSettings(),
  putSettings: (values: Record<string, unknown>) => store.putSettings(values),
  startRun: async (body: RunRequest) => ({
    run_id: startRun({ ...body, tests: body.tests.map((t) => ({ ...t, expected: t.expected?.trim() ? t.expected : null })) }),
  }),
  cancelRun: async (id: string) => { cancelRun(id); return { ok: true }; },
};

export const streamRun = (runId: string, onEvent: (ev: RunEvent) => void) => subscribeRun(runId, onEvent);

