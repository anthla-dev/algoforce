import { newCaseId } from '../api';
import { LIMITS, clamp } from '../core/limits';
import { MAX_CASE_CHARS, MAX_FILES, MAX_FILE_CHARS, MAX_TOTAL_FILE_CHARS } from '../core/files';
import { isFileName } from '../core/command';
import type { Checker, Problem, Standard, TestCase } from '../core/types';

const DB_NAME = 'algoforce-workspace';
const STORE = 'workspace';
const KEY = 'problem';
const FORMAT = 1;
const OPEN_TIMEOUT_MS = 3000;
const SAVE_DELAY_MS = 300;
const BACKUP_KEY = 'algoforce.unsaved';

const CHECKERS: Record<Checker, true> = { tokens: true, tokens_ci: true, float: true, lines: true, exact: true };
const STANDARDS: Record<Standard, true> = { 'c++20': true, 'c++23': true };

export type SaveStatus = 'saved' | 'unavailable' | 'full' | 'failed';

export interface Workspace {
  available: boolean;
  saved: unknown;
  fromBackup?: boolean;
}

export interface Saver {
  schedule: (problem: Problem) => void;
  flush: () => void;
  hide: () => void;
}

interface SavedRecord {
  format: number;
  savedAt: number;
  problem: Problem;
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

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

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

export const savedAt = (record: unknown) => (isRecord(record) && typeof record.savedAt === 'number' ? record.savedAt : 0);

function readBackup(): unknown {
  try {
    const text = localStorage.getItem(BACKUP_KEY);
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

function writeBackup(record: SavedRecord) {
  try {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(record));
  } catch {}
}

function clearBackup(upTo: number) {
  try {
    if (localStorage.getItem(BACKUP_KEY) !== null && savedAt(readBackup()) <= upTo) localStorage.removeItem(BACKUP_KEY);
  } catch {}
}

export function pickNewer(stored: unknown, backup: unknown): { saved: unknown; fromBackup: boolean } {
  return backup !== undefined && savedAt(backup) > savedAt(stored) ? { saved: backup, fromBackup: true } : { saved: stored, fromBackup: false };
}

export function loadWorkspace(): Promise<Workspace> {
  const unavailable: Workspace = { available: false, saved: undefined };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = connect()
    .then(get)
    .then((stored): Workspace => ({ available: true, ...pickNewer(stored, readBackup()) }), () => unavailable);
  const timeout = new Promise<Workspace>((resolve) => {
    timer = setTimeout(() => resolve(unavailable), OPEN_TIMEOUT_MS);
  });
  return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
}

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
    const id = typeof t.id === 'string' && /^[\w-]{1,64}$/.test(t.id) && t.id !== '__proto__' && !ids.has(t.id) ? t.id : newCaseId();
    ids.add(id);
    tests.push({ id, input: t.input.slice(0, MAX_CASE_CHARS), expected: typeof t.expected === 'string' ? t.expected.slice(0, MAX_CASE_CHARS) : null });
  }
  const files: Record<string, string> = {};
  if (isRecord(p.files)) {
    let total = 0;
    for (const [name, text] of Object.entries(p.files)) {
      if (Object.keys(files).length >= MAX_FILES) break;
      if (!isFileName(name) || typeof text !== 'string') continue;
      files[name] = text.slice(0, Math.min(MAX_FILE_CHARS, MAX_TOTAL_FILE_CHARS - total));
      total += files[name].length;
    }
  }
  return {
    name: typeof p.name === 'string' ? p.name.slice(0, 500) : fresh.name,
    time_limit_ms: numberIn(p.time_limit_ms, LIMITS.minTimeMs, LIMITS.maxTimeMs, fresh.time_limit_ms),
    memory_limit_mb: numberIn(p.memory_limit_mb, LIMITS.minMemoryMb, LIMITS.maxMemoryMb, fresh.memory_limit_mb),
    checker: typeof p.checker === 'string' && Object.hasOwn(CHECKERS, p.checker) ? (p.checker as Checker) : fresh.checker,
    eps: numberIn(p.eps, 0, 1, fresh.eps),
    std: typeof p.std === 'string' && Object.hasOwn(STANDARDS, p.std) ? (p.std as Standard) : fresh.std,
    source: typeof p.source === 'string' ? p.source : fresh.source,
    tests: tests.length ? tests : fresh.tests,
    files,
  };
}

export function createSaver(available: boolean, onStatus: (status: SaveStatus) => void, loadedAt = 0): Saver {
  let pending: Problem | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;
  let lastStamp = loadedAt;
  let newest: SavedRecord | null = null;
  let confirmed = 0;

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending) return;
    lastStamp = Math.max(Date.now(), lastStamp + 1);
    const record: SavedRecord = { format: FORMAT, savedAt: lastStamp, problem: pending };
    newest = record;
    pending = null;
    const seq = ++latest;
    connect()
      .then((db) => put(db, record))
      .then(
        () => {
          confirmed = Math.max(confirmed, record.savedAt);
          clearBackup(confirmed);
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
    hide() {
      flush();
      if (newest && newest.savedAt > confirmed) writeBackup(newest);
    },
  };
}
