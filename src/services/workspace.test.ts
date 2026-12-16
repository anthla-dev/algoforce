import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultLayout, isVisible, moveView } from '../core/layout';
import { defaultTemplate, startPosition } from '../core/prefs';
import type { CompileResult, RunEvent } from '../core/run';
import { toSaved } from '../core/saved-problem';
import { freshProblem } from '../core/problem';
import { LOCAL_KEYS, type SavedWorkspace } from './storage';
import { createWorkspace } from './workspace';

const fake = vi.hoisted(() => ({
  local: new Map<string, unknown>(),
  writes: [] as { key: string; value: unknown }[],
  scheduled: 0,
  runs: [] as { tests: string[]; emit: (event: unknown) => void; cancelled: boolean }[],
  downloads: [] as { name: string; text: string }[],
}));

vi.mock('./storage', async (original) => ({
  ...(await original<typeof import('./storage')>()),
  readLocal: (key: string) => fake.local.get(key),
  writeLocal: (key: string, value: unknown) => {
    fake.local.set(key, structuredClone(value));
    fake.writes.push({ key, value });
  },
  createSaver: () => ({ schedule: () => { fake.scheduled++; }, flush: () => {}, hide: () => {} }),
}));

vi.mock('./judge', () => ({
  startRun: (request: { tests: { id: string }[] }, onEvent: (event: unknown) => void) => {
    const run = { tests: request.tests.map((t) => t.id), emit: onEvent, cancelled: false };
    fake.runs.push(run);
    return { cancel: () => { run.cancelled = true; } };
  },
}));

vi.mock('./download', () => ({
  downloadText: (name: string, text: string) => fake.downloads.push({ name, text }),
}));

vi.mock('./platform', () => ({ DEFAULT_FONT_SIZE: 14 }));

const WIDTH = 1280;
const NOTHING_SAVED: SavedWorkspace = { available: true, saved: undefined, fromBackup: false };

const compiled = (ok: boolean): RunEvent => ({
  type: 'compiled',
  result: { ok, cached: false, timeMs: 100, output: '', reason: null, diagnostics: [] } satisfies CompileResult,
});

const finished: RunEvent = { type: 'finished', summary: { verdict: 'AC', passed: 1, total: 1, maxTimeMs: 1, maxMemoryKb: 1, firstFailed: null } };

beforeEach(() => {
  fake.local.clear();
  fake.writes = [];
  fake.scheduled = 0;
  fake.runs = [];
  fake.downloads = [];
  vi.stubGlobal('window', { innerWidth: WIDTH, addEventListener: () => {} });
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('workspace', () => {
  it('starts a fresh problem from the template with the cursor on its blank line', () => {
    const w = createWorkspace(NOTHING_SAVED);
    expect(w.problem.get().source).toBe(defaultTemplate(4));
    expect(w.editor.get().reveal).toEqual(startPosition(defaultTemplate(4)));
    expect(w.layout.get()).toEqual(defaultLayout(WIDTH));
    expect(w.views.get()).toEqual({ cases: true, output: true, terminal: true });
  });

  it('restores the saved problem without moving the cursor, and saves a newer backup straight away', () => {
    const saved = toSaved({ ...freshProblem('int main() { return 0; }\n'), name: 'Saved' }, 1);
    const w = createWorkspace({ available: true, saved, fromBackup: false });
    expect([w.problem.get().name, w.editor.get().reveal]).toEqual(['Saved', null]);
    expect(fake.scheduled).toBe(0);
    createWorkspace({ available: true, saved, fromBackup: true });
    expect(fake.scheduled).toBe(1);
  });

  it('reads the saved settings, panel switches and layout, leaving turned-off panels out', () => {
    fake.local.set(LOCAL_KEYS.prefs, { tabSize: 2, fontSize: 99 });
    fake.local.set(LOCAL_KEYS.views, { terminal: false });
    fake.local.set(LOCAL_KEYS.layout, moveView(defaultLayout(WIDTH), 'terminal', 'right'));
    const w = createWorkspace(NOTHING_SAVED);
    expect(w.prefs.get()).toMatchObject({ tabSize: 2, fontSize: 14 });
    expect(w.problem.get().source).toBe(defaultTemplate(2));
    expect(w.layout.get().right.views).toEqual(['cases']);
    expect(w.layout.get().bottom.views).toEqual(['output']);
  });

  it('saves settings, panel switches, layout and tabs in the browser as they change', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.updatePrefs({ autocomplete: false });
    w.setViewEnabled('output', false);
    w.newFile();
    expect(fake.local.get(LOCAL_KEYS.prefs)).toMatchObject({ autocomplete: false });
    expect(fake.local.get(LOCAL_KEYS.views)).toEqual({ cases: true, output: false, terminal: true });
    expect((fake.local.get(LOCAL_KEYS.layout) as ReturnType<typeof defaultLayout>).bottom.views).toEqual(['terminal']);
    expect(fake.local.get(LOCAL_KEYS.tabs)).toEqual({ open: ['in1'], active: 'in1' });
    expect(fake.scheduled).toBeGreaterThan(0);
  });

  it('runs the cases, shows Test cases, and shows Output when the build fails', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.layout.set({ ...w.layout.get(), right: { ...w.layout.get().right, open: false }, bottom: { ...w.layout.get().bottom, active: 'terminal' } });
    w.runCases('all');
    expect(fake.runs).toHaveLength(1);
    expect(fake.runs[0].tests).toEqual(w.problem.get().tests.map((t) => t.id));
    expect(w.run.get().phase).toBe('compiling');
    expect(isVisible(w.layout.get(), 'cases')).toBe(true);
    fake.runs[0].emit(compiled(false));
    expect(isVisible(w.layout.get(), 'output')).toBe(true);
    expect(w.run.get().compile?.ok).toBe(false);
  });

  it('cancels the old run when a new one starts and ignores its late events', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.runCases('all');
    w.runCases('all');
    expect(fake.runs.map((r) => r.cancelled)).toEqual([true, false]);
    fake.runs[0].emit(compiled(false));
    expect(w.run.get().compile).toBeNull();
    fake.runs[1].emit(compiled(true));
    fake.runs[1].emit(finished);
    expect(w.run.get().phase).toBe('done');
    w.stop();
    expect(fake.runs[1].cancelled).toBe(false);
  });

  it('neither runs nor shows a panel that is turned off', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.setViewEnabled('cases', false);
    w.runCases('all');
    expect(fake.runs).toHaveLength(0);
    expect(w.showView('cases')).toBe(false);
    w.setViewEnabled('cases', true);
    w.setViewEnabled('output', false);
    w.runCases('all');
    fake.runs[0].emit(compiled(false));
    expect(w.layout.get().bottom.views).toEqual(['terminal']);
    expect(w.showView('output')).toBe(false);
    expect(w.showView('files')).toBe(true);
  });

  it('stops the run when Test cases is turned off, and shows a panel that is turned back on', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.runCases('all');
    w.setViewEnabled('output', false);
    w.setViewEnabled('output', true);
    expect(fake.runs[0].cancelled).toBe(false);
    w.setViewEnabled('cases', false);
    expect(fake.runs[0].cancelled).toBe(true);
    fake.runs[0].emit({ type: 'failed', message: 'cancelled' });
    expect(w.run.get().phase).toBe('done');
    w.setViewEnabled('terminal', false);
    w.layout.set({ ...w.layout.get(), bottom: { ...w.layout.get().bottom, open: false } });
    w.setViewEnabled('terminal', true);
    expect(isVisible(w.layout.get(), 'terminal')).toBe(true);
    w.setViewEnabled('cases', true);
    expect(isVisible(w.layout.get(), 'cases')).toBe(true);
  });

  it('resets the layout around the switches, and resets the panels to everything on', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.setViewEnabled('terminal', false);
    w.layout.set(moveView(w.layout.get(), 'output', 'left'));
    w.resetLayout();
    expect(w.layout.get().bottom.views).toEqual(['output']);
    expect(w.views.get().terminal).toBe(false);
    w.resetPanels();
    expect(w.views.get()).toEqual({ cases: true, output: true, terminal: true });
    expect(w.layout.get()).toEqual(defaultLayout(WIDTH));
  });

  it('starts a new problem: stops the run, clears results and tabs, and tells the terminal', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.edit({ name: 'Old', source: 'int main() {}\n' });
    w.newFile();
    w.runCases('all');
    w.newProblem();
    expect(fake.runs[0].cancelled).toBe(true);
    expect(w.run.get().phase).toBe('idle');
    expect([w.problem.get().name, w.problem.get().source, w.problem.get().files]).toEqual(['', defaultTemplate(4), {}]);
    expect(w.tabs.get()).toEqual({ open: [], active: 'main.cpp' });
    expect(w.generation.get()).toBe(1);
    expect(w.editor.get().reveal).toEqual(startPosition(defaultTemplate(4)));
    fake.runs[0].emit(compiled(true));
    expect(w.run.get().compile).toBeNull();
  });

  it('adds, renames and deletes input files along with their tabs, and jumps to a line of main.cpp', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.newFile();
    w.newFile();
    expect(Object.keys(w.problem.get().files)).toEqual(['in1', 'in2']);
    expect(w.tabs.get()).toEqual({ open: ['in1', 'in2'], active: 'in2' });
    expect(w.editor.get().focus).toBe(2);
    w.renameFile('in1', 'sample');
    expect(w.tabs.get().open).toEqual(['sample', 'in2']);
    w.renameFile('in2', 'sample');
    expect(Object.keys(w.problem.get().files).sort()).toEqual(['in2', 'sample']);
    w.deleteFile('in2');
    w.deleteFile('nope');
    expect(w.tabs.get()).toEqual({ open: ['sample'], active: 'sample' });
    w.jumpTo(7);
    expect([w.tabs.get().active, w.editor.get().reveal]).toEqual(['main.cpp', { line: 7 }]);
  });

  it('adds a case and runs one case, or nothing when it is gone', () => {
    const w = createWorkspace(NOTHING_SAVED);
    const id = w.addCase();
    expect(w.problem.get().tests.map((t) => t.id)).toEqual([w.problem.get().tests[0].id, id]);
    w.runCases({ caseId: 'missing' });
    expect(fake.runs).toHaveLength(0);
    w.runCases({ caseId: id });
    expect(fake.runs[0].tests).toEqual([id]);
  });

  it('makes no more files than the limit allows', () => {
    const w = createWorkspace(NOTHING_SAVED);
    for (let i = 0; i < 60; i++) w.newFile();
    expect(Object.keys(w.problem.get().files)).toHaveLength(50);
  });

  it('keeps the cursor state, and its scopes, the same object while nothing changes', () => {
    const w = createWorkspace(NOTHING_SAVED);
    const scope = { kind: 'function' as const, name: 'main' };
    w.setCursor({ line: 3, column: 5, selected: 0, scopes: [scope] });
    const first = w.cursor.get();
    w.setCursor({ line: 3, column: 5, selected: 0, scopes: [{ ...scope }] });
    expect(w.cursor.get()).toBe(first);
    for (const patch of [{ line: 4 }, { column: 6 }, { selected: 2 }]) {
      w.setCursor({ ...first, ...patch, scopes: [{ ...scope }] });
      expect(w.cursor.get()).toMatchObject(patch);
      expect(w.cursor.get().scopes).toBe(first.scopes);
      w.setCursor(first);
    }
    w.setCursor({ ...first, scopes: [{ kind: 'type', name: 'Seg' }] });
    expect(w.cursor.get().scopes).toEqual([{ kind: 'type', name: 'Seg' }]);
  });

  it('copies a case’s output into its expected output only once it has run', () => {
    const w = createWorkspace(NOTHING_SAVED);
    const id = w.problem.get().tests[0].id;
    w.copyOutputToExpected(id);
    expect(w.problem.get().tests[0].expected).toBe('');
    w.runCases('all');
    fake.runs[0].emit({ type: 'caseFinished', result: { id, verdict: 'RAN', reason: '', stdout: '42\n' } });
    w.copyOutputToExpected(id);
    expect(w.problem.get().tests[0].expected).toBe('42\n');
    w.removeCase(id);
    expect(w.run.get().cases[id]).toBeUndefined();
  });

  it('follows a new tab size in untouched template code but leaves edited code alone', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.updatePrefs({ tabSize: 2 });
    expect(w.problem.get().source).toBe(defaultTemplate(2));
    expect(w.editor.get().reveal).toEqual(startPosition(defaultTemplate(2)));
    w.edit({ source: 'mine' });
    w.updatePrefs({ tabSize: 4 });
    expect(w.problem.get().source).toBe('mine');
  });

  it('downloads the code named after the problem', () => {
    const w = createWorkspace(NOTHING_SAVED);
    w.edit({ name: 'A. Watermelon', source: 'code' });
    w.download();
    expect(fake.downloads).toHaveLength(1);
    expect(fake.downloads[0].text).toBe('code');
    expect(fake.downloads[0].name).toMatch(/\.cpp$/);
  });

  it('lets the terminal read the editor files and hear about changes, but not change them', () => {
    const w = createWorkspace(NOTHING_SAVED);
    let changes = 0;
    const stop = w.terminal.onChange(() => changes++);
    w.setFile('in1', '5\n');
    expect([w.terminal.source(), w.terminal.files(), changes]).toEqual([defaultTemplate(4), { in1: '5\n' }, 1]);
    stop();
    w.edit({ source: 'x' });
    expect(changes).toBe(1);
    expect(Object.keys(w.terminal).sort()).toEqual(['files', 'onChange', 'source']);
  });
});
