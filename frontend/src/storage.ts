// Local-first persistence (IndexedDB), replacing backend/app/store.py. Tests live inside their
// problem's record, so one problem is one row, which is also the unit the Phase 2 sync will send.
import type { Problem, ProblemSummary } from './types';

type Row = Problem & { created_at: number; updated_at: number };
let dbp: Promise<IDBDatabase> | null = null;

const open = () => (dbp ??= new Promise((resolve, reject) => {
  const r = indexedDB.open('cfide', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('problems', { keyPath: 'id', autoIncrement: true });
    r.result.createObjectStore('settings');
  };
  r.onsuccess = () => { void navigator.storage?.persist?.(); resolve(r.result); };
  r.onerror = () => reject(r.error);
}));

async function tx(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest[]): Promise<unknown[]> {
  const t = (await open()).transaction(store, mode);
  const reqs = f(t.objectStore(store));
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve(reqs.map((q) => q.result));
    t.onerror = t.onabort = () => reject(t.error);
  });
}

const now = () => Date.now() / 1000;
const withIds = (tests: Problem['tests']) => tests.map((t) => ({ ...t, id: t.id || crypto.randomUUID().slice(0, 12) }));

export async function listProblems(): Promise<ProblemSummary[]> {
  const [rows] = (await tx('problems', 'readonly', (s) => [s.getAll()])) as [Row[]];
  return rows.map((p) => ({ id: p.id, name: p.name, url: p.url, grp: p.grp, updated_at: p.updated_at, tests: p.tests.length }))
    .sort((a, b) => b.updated_at - a.updated_at);
}

export async function getProblem(id: number): Promise<Problem> {
  const [row] = (await tx('problems', 'readonly', (s) => [s.get(id)])) as [Row | undefined];
  if (!row) throw new Error('problem not found');
  return row;
}

export async function createProblem(data: Omit<Problem, 'id'>): Promise<Problem> {
  const row = { ...data, tests: withIds(data.tests), created_at: now(), updated_at: now() };
  const [id] = await tx('problems', 'readwrite', (s) => [s.add(row)]);
  return { ...row, id: id as number };
}

export async function updateProblem(id: number, patch: Partial<Omit<Problem, 'id'>>): Promise<Problem> {
  const cur = await getProblem(id);
  const row = { ...cur, ...patch, id, tests: withIds(patch.tests ?? cur.tests), updated_at: now() };
  await tx('problems', 'readwrite', (s) => [s.put(row)]);
  return row;
}

export const deleteProblem = (id: number) => tx('problems', 'readwrite', (s) => [s.delete(id)]).then(() => ({ ok: true }));

export async function getSettings(): Promise<Record<string, unknown>> {
  const [keys, values] = (await tx('settings', 'readonly', (s) => [s.getAllKeys(), s.getAll()])) as [unknown[], unknown[]];
  return Object.fromEntries(keys.map((k, i) => [String(k), values[i]]));
}

export async function putSettings(values: Record<string, unknown>) {
  await tx('settings', 'readwrite', (s) => Object.entries(values).map(([k, v]) => s.put(v, k)));
  return getSettings();
}
