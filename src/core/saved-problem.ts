import { isFileName, type Files } from './files';
import { LIMITS, clamp } from './limits';
import { isChecker, isStandard, newCaseId, type Problem, type TestCase } from './problem';

export const SAVE_FORMAT = 1;

export interface SavedRecord {
  format: number;
  savedAt: number;
  problem: {
    name: string;
    time_limit_ms: number;
    memory_limit_mb: number;
    checker: string;
    eps: number;
    std: string;
    source: string;
    tests: TestCase[];
    files: Files;
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const toSaved = (p: Problem, savedAt: number): SavedRecord => ({
  format: SAVE_FORMAT,
  savedAt,
  problem: {
    name: p.name,
    time_limit_ms: p.timeLimitMs,
    memory_limit_mb: p.memoryLimitMb,
    checker: p.checker,
    eps: p.eps,
    std: p.std,
    source: p.source,
    tests: p.tests,
    files: p.files,
  },
});

export const savedAt = (record: unknown) => (isRecord(record) && typeof record.savedAt === 'number' ? record.savedAt : 0);

export function pickNewer(stored: unknown, backup: unknown): { saved: unknown; fromBackup: boolean } {
  return backup !== undefined && savedAt(backup) > savedAt(stored) ? { saved: backup, fromBackup: true } : { saved: stored, fromBackup: false };
}

const numberIn = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;

function restoreTests(saved: unknown): TestCase[] {
  const tests: TestCase[] = [];
  const ids = new Set<string>();
  for (const t of Array.isArray(saved) ? saved : []) {
    if (tests.length >= LIMITS.maxCases) break;
    if (!isRecord(t) || typeof t.input !== 'string') continue;
    const id = typeof t.id === 'string' && /^[\w-]{1,64}$/.test(t.id) && t.id !== '__proto__' && !ids.has(t.id) ? t.id : newCaseId();
    ids.add(id);
    tests.push({
      id,
      input: t.input.slice(0, LIMITS.caseChars),
      expected: typeof t.expected === 'string' ? t.expected.slice(0, LIMITS.caseChars) : null,
    });
  }
  return tests;
}

function restoreFiles(saved: unknown): Files {
  const files: Files = {};
  if (!isRecord(saved)) return files;
  let total = 0;
  for (const [name, text] of Object.entries(saved)) {
    if (Object.keys(files).length >= LIMITS.maxFiles) break;
    if (!isFileName(name) || typeof text !== 'string') continue;
    files[name] = text.slice(0, Math.min(LIMITS.fileChars, LIMITS.totalFileChars - total));
    total += files[name].length;
  }
  return files;
}

export function restoreProblem(saved: unknown, fresh: Problem): Problem | null {
  if (!isRecord(saved) || saved.format !== SAVE_FORMAT || !isRecord(saved.problem)) return null;
  const p = saved.problem;
  const tests = restoreTests(p.tests);
  return {
    name: typeof p.name === 'string' ? p.name.slice(0, LIMITS.nameChars) : fresh.name,
    timeLimitMs: numberIn(p.time_limit_ms, LIMITS.minTimeMs, LIMITS.maxTimeMs, fresh.timeLimitMs),
    memoryLimitMb: numberIn(p.memory_limit_mb, LIMITS.minMemoryMb, LIMITS.maxMemoryMb, fresh.memoryLimitMb),
    checker: isChecker(p.checker) ? p.checker : fresh.checker,
    eps: numberIn(p.eps, 0, 1, fresh.eps),
    std: isStandard(p.std) ? p.std : fresh.std,
    source: typeof p.source === 'string' ? p.source : fresh.source,
    tests: tests.length ? tests : fresh.tests,
    files: restoreFiles(p.files),
  };
}
