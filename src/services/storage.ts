import type { Problem } from '../core/problem';
import { pickNewer, savedAt, toSaved, type SavedRecord } from '../core/saved-problem';

export const LOCAL_KEYS = {
  prefs: 'skeletal.settings',
  tabs: 'skeletal.tabs',
  layout: 'skeletal.layout',
  views: 'skeletal.views',
  history: 'skeletal.history',
  unsaved: 'skeletal.unsaved',
};

export type SaveStatus = 'saved' | 'unavailable' | 'full' | 'failed';

export interface SavedWorkspace {
  available: boolean;
  saved: unknown;
  fromBackup: boolean;
}

interface Saver {
  schedule: (problem: Problem) => void;
  flush: () => void;
  hide: () => void;
}

const DB_NAME = 'skeletal-workspace';
const STORE = 'workspace';
const KEY = 'problem';
const OPEN_TIMEOUT_MS = 3000;
const SAVE_DELAY_MS = 300;

export function readLocal(key: string): unknown {
  try {
    const text = localStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function removeLocal(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    return;
  }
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

function clearUnsaved(upTo: number) {
  if (savedAt(readLocal(LOCAL_KEYS.unsaved)) <= upTo) removeLocal(LOCAL_KEYS.unsaved);
}

export function loadSavedWorkspace(): Promise<SavedWorkspace> {
  const unavailable: SavedWorkspace = { available: false, saved: undefined, fromBackup: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = connect()
    .then(get)
    .then((stored): SavedWorkspace => ({ available: true, ...pickNewer(stored, readLocal(LOCAL_KEYS.unsaved)) }), () => unavailable);
  const timeout = new Promise<SavedWorkspace>((resolve) => {
    timer = setTimeout(() => resolve(unavailable), OPEN_TIMEOUT_MS);
  });
  return Promise.race([read, timeout]).finally(() => clearTimeout(timer));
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
    const record = toSaved(pending, lastStamp);
    newest = record;
    pending = null;
    const seq = ++latest;
    connect()
      .then((db) => put(db, record))
      .then(
        () => {
          confirmed = Math.max(confirmed, record.savedAt);
          clearUnsaved(confirmed);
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
      if (newest && newest.savedAt > confirmed) writeLocal(LOCAL_KEYS.unsaved, newest);
    },
  };
}
