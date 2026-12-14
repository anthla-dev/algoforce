import { newCaseId } from './api';
import { LIMITS, clamp } from './judge/limits';
import type { Checker, Problem, Standard, TestCase } from './types';

const DB_NAME = 'algoforce-workspace';
const STORE = 'workspace';
const KEY = 'problem';
const FORMAT = 1;
const OPEN_TIMEOUT_MS = 3000;
const SAVE_DELAY_MS = 300;

const CHECKERS: Record<Checker, true> = { tokens: true, tokens_ci: true, float: true, lines: true, exact: true };
const STANDARDS: Record<Standard, true> = { 'c++20': true, 'c++23': true };

export type SaveStatus = 'saved' | 'unavailable' | 'full' | 'failed';

export interface Workspace {
  available: boolean;
  saved: unknown;
}

export interface Saver {
  schedule: (problem: Problem) => void;
  flush: () => void;
}

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        connection = null;
      };
      db.onclose = () => {
        connection = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    connection = null;
    throw e;
  });
  return connection;
}

function put(db: IDBDatabase, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, KEY);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException('The save was cancelled', 'AbortError'));
    tx.commit?.();
  });
}

function get(db: IDBDatabase): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadWorkspace(): Promise<Workspace> {
  const unavailable: Workspace = { available: false, saved: undefined };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = connect()
    .then(get)
    .then((saved): Workspace => ({ available: true, saved }), () => unavailable);
  const timeout = new Promise<Workspace>((resolve) => {
    timer = setTimeout(() => resolve(unavailable), OPEN_TIMEOUT_MS);
  });
  return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const numberIn = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

export function restoreProblem(saved: unknown, fresh: Problem): Problem | null {
  if (!isRecord(saved) || saved.format !== FORMAT || !isRecord(saved.problem)) return null;
  const p = saved.problem;
  const tests: TestCase[] = [];
  const ids = new Set<string>();
  for (const t of Array.isArray(p.tests) ? p.tests : []) {
    if (tests.length >= LIMITS.maxCases) break;
    if (!isRecord(t) || typeof t.input !== 'string') continue;
    const id = typeof t.id === 'string' && t.id && !ids.has(t.id) ? t.id : newCaseId();
    ids.add(id);
    tests.push({ id, input: t.input, expected: typeof t.expected === 'string' ? t.expected : null });
  }
  return {
    name: typeof p.name === 'string' ? p.name : fresh.name,
    time_limit_ms: numberIn(p.time_limit_ms, LIMITS.minTimeMs, LIMITS.maxTimeMs, fresh.time_limit_ms),
    memory_limit_mb: numberIn(p.memory_limit_mb, LIMITS.minMemoryMb, LIMITS.maxMemoryMb, fresh.memory_limit_mb),
    checker: typeof p.checker === 'string' && Object.hasOwn(CHECKERS, p.checker) ? (p.checker as Checker) : fresh.checker,
    eps: numberIn(p.eps, 0, 1, fresh.eps),
    std: typeof p.std === 'string' && Object.hasOwn(STANDARDS, p.std) ? (p.std as Standard) : fresh.std,
    source: typeof p.source === 'string' ? p.source : fresh.source,
    tests: tests.length ? tests : fresh.tests,
  };
}

export function createSaver(available: boolean, onStatus: (status: SaveStatus) => void): Saver {
  let pending: Problem | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    const value = { format: FORMAT, problem: pending };
    pending = null;
    const seq = ++latest;
    connect()
      .then((db) => put(db, value))
      .then(
        () => {
          if (seq === latest) onStatus('saved');
        },
        (e) => {
          const full = e instanceof DOMException && e.name === 'QuotaExceededError';
          if (!full) connection = null;
          if (seq === latest) onStatus(full ? 'full' : 'failed');
        },
      );
  };

  return {
    schedule(problem) {
      if (!available) return;
      pending = problem;
      clearTimeout(timer);
      timer = setTimeout(flush, SAVE_DELAY_MS);
    },
    flush,
  };
}
