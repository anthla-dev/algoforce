// Everything now runs in the browser: problems live in IndexedDB and code is compiled and run
// with Clang/WebAssembly in Web Workers. The exports keep the shape the server API had.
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

const CPP: Language = {
  id: 'cpp20', name: 'C++20 (Clang, in your browser)', monaco: 'cpp', version: 'Clang 22 / WebAssembly',
  compile: 'clang++ -std=c++20 -O2 -flto=thin -DONLINE_JUDGE -fno-exceptions', run: 'WebAssembly in a Web Worker', debug: false,
  notes: 'Runs in your browser: no try/catch (exceptions are off), no <ext/pb_ds>, long and size_t are 32-bit, '
    + 'writing through a null pointer does not crash, the stack is 64 MB, and in Chrome simple recursion fails past about 13,000 calls. '
    + 'Times are wall-clock and about 2× slower than native.',
  template: TEMPLATE,
};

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

/** Competitive Companion needs a local server; the hosted app has none, so there are no server events. */
export const streamServerEvents = (_onEvent: (ev: { type: string; id?: number; name?: string }) => void) => () => {};
