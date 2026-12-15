import { SOURCE, downloadName, fileText, nextInputName } from '../core/files';
import {
  ALL_VIEWS, defaultLayout, isEnabled, normalizeEnabledViews, normalizeLayout, reveal, withViews, type OptionalView, type ViewId,
} from '../core/layout';
import { LIMITS } from '../core/limits';
import { defaultPrefs, normalizePrefs, startPosition, startingCode, type EditorPrefs } from '../core/prefs';
import {
  freshProblem, newCaseId, withCase, withCaseChanged, withDefaultSettings, withFile, withRenamedFile, withoutCase,
  type Problem, type TestCase,
} from '../core/problem';
import { IDLE_RUN, applyRunEvent, beginRun, casesToRun, forgetCase, type RunScope, type RunState } from '../core/run';
import { restoreProblem, savedAt } from '../core/saved-problem';
import { sameScopes, type Scope } from '../core/symbols';
import { ONLY_SOURCE, closeTab, normalizeTabs, openTab, renameTab } from '../core/tabs';
import { downloadText } from './download';
import { startRun, type RunHandle } from './judge';
import { DEFAULT_FONT_SIZE } from './platform';
import type { ShellHost } from './shell';
import { LOCAL_KEYS, createSaver, readLocal, writeLocal, type SaveStatus, type SavedWorkspace } from './storage';
import { createStore, persist } from './store';

export interface Reveal {
  line: number;
  column?: number;
}

export interface CursorState {
  line: number;
  column: number;
  selected: number;
  scopes: Scope[];
}

interface EditorRequests {
  reveal: Reveal | null;
  focus: number;
}

type TerminalBridge = Omit<ShellHost, 'write' | 'cols' | 'clearScreen'>;

export const DEFAULT_PREFS = defaultPrefs(DEFAULT_FONT_SIZE);


export function createWorkspace(saved: SavedWorkspace) {
  const prefs = persist(createStore(normalizePrefs(readLocal(LOCAL_KEYS.prefs), DEFAULT_PREFS)), (p) => writeLocal(LOCAL_KEYS.prefs, p));
  const views = persist(createStore(normalizeEnabledViews(readLocal(LOCAL_KEYS.views))), (v) => writeLocal(LOCAL_KEYS.views, v));
  const layout = persist(createStore(normalizeLayout(readLocal(LOCAL_KEYS.layout), window.innerWidth, views.get())), (l) => writeLocal(LOCAL_KEYS.layout, l));
  const tabs = persist(createStore(normalizeTabs(readLocal(LOCAL_KEYS.tabs))), (t) => writeLocal(LOCAL_KEYS.tabs, t));
  const saveStatus = createStore<SaveStatus>(saved.available ? 'saved' : 'unavailable');
  const saver = createSaver(saved.available, saveStatus.set, savedAt(saved.saved));
  const fresh = freshProblem(startingCode(prefs.get()));
  const problem = persist(createStore(restoreProblem(saved.saved, fresh) ?? fresh), saver.schedule);
  const run = createStore<RunState>(IDLE_RUN);
  const cursor = createStore<CursorState>({ line: 1, column: 1, selected: 0, scopes: [] });
  const generation = createStore(0);
  const editor = createStore<EditorRequests>({
    reveal: problem.get().source === startingCode(prefs.get()) ? startPosition(problem.get().source) : null,
    focus: 0,
  });
  if (saved.fromBackup) saver.schedule(problem.get());
  window.addEventListener('pagehide', saver.hide);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saver.hide();
  });

  let active: { token: object; handle: RunHandle } | null = null;

  const edit = (patch: Partial<Problem>) => problem.update((p) => ({ ...p, ...patch }));
  const revealInEditor = (at: Reveal | null) => editor.update((e) => ({ ...e, reveal: at }));
  const showView = (view: ViewId) => {
    if (!isEnabled(views.get(), view)) return false;
    layout.update((l) => reveal(l, view));
    return true;
  };

  const resetLayout = () => layout.set(withViews(defaultLayout(window.innerWidth), views.get()));

  const setFile = (name: string, text: string | null) => problem.update((p) => withFile(p, name, text));

  const openFile = (name: string) => {
    tabs.update((t) => openTab(t, name));
    editor.update((e) => ({ ...e, focus: e.focus + 1 }));
  };

  const cancelRun = () => {
    active?.handle.cancel();
    active = null;
  };

  const terminal: TerminalBridge = {
    source: () => problem.get().source,
    std: () => problem.get().std,
    memoryMb: () => problem.get().memoryLimitMb,
    files: () => problem.get().files,
    setFile,
    openFile,
  };

  return {
    problem,
    saveStatus,
    prefs,
    views,
    layout,
    tabs,
    run,
    cursor,
    generation,
    editor,
    edit,
    setFile,
    openFile,
    showView,

    newProblem() {
      cancelRun();
      run.set(IDLE_RUN);
      const next = freshProblem(startingCode(prefs.get()));
      problem.set(next);
      tabs.set(ONLY_SOURCE);
      generation.update((n) => n + 1);
      revealInEditor(startPosition(next.source));
    },

    runCases(scope: RunScope) {
      if (!views.get().cases) return;
      const p = problem.get();
      const tests = casesToRun(p.tests, run.get().cases, scope);
      if (!tests.length) return;
      active?.handle.cancel();
      run.update((s) => beginRun(s, tests.map((t) => t.id)));
      showView('cases');
      const token = {};
      const handle = startRun({ ...p, tests }, (event) => {
        if (active?.token !== token) return;
        if (event.type === 'finished' || event.type === 'failed') active = null;
        if (event.type === 'compiled' && !event.result.ok) showView('output');
        run.update((s) => applyRunEvent(s, event));
      });
      active = { token, handle };
    },

    stop() {
      active?.handle.cancel();
    },

    download() {
      const p = problem.get();
      downloadText(downloadName(p.name), p.source, 'text/x-c++src');
    },

    closeTab(name: string) {
      tabs.update((t) => closeTab(t, name));
    },

    newFile() {
      const files = problem.get().files;
      if (Object.keys(files).length >= LIMITS.maxFiles) return;
      const name = nextInputName(files);
      setFile(name, '');
      openFile(name);
    },

    renameFile(from: string, to: string) {
      const next = withRenamedFile(problem.get(), from, to);
      if (!next) return;
      problem.set(next);
      tabs.update((t) => renameTab(t, from, to));
    },

    deleteFile(name: string) {
      if (fileText(problem.get().files, name) === undefined) return;
      setFile(name, null);
      tabs.update((t) => closeTab(t, name));
    },

    jumpTo(line: number) {
      tabs.update((t) => openTab(t, SOURCE));
      revealInEditor({ line });
    },

    resetLayout,

    setViewEnabled(view: OptionalView, on: boolean) {
      if (view === 'cases' && !on) active?.handle.cancel();
      views.update((v) => ({ ...v, [view]: on }));
      layout.update((l) => withViews(l, views.get()));
      if (on) showView(view);
    },

    resetPanels() {
      views.set(ALL_VIEWS);
      resetLayout();
    },

    addCase(): string {
      const id = newCaseId();
      problem.update((p) => withCase(p, id));
      return id;
    },

    updateCase(id: string, patch: Partial<Omit<TestCase, 'id'>>) {
      problem.update((p) => withCaseChanged(p, id, patch));
    },

    removeCase(id: string) {
      problem.update((p) => withoutCase(p, id));
      run.update((s) => forgetCase(s, id));
    },

    copyOutputToExpected(id: string) {
      const s = run.get().cases[id];
      if (s?.status === 'done' && s.result.stdout !== undefined) problem.update((p) => withCaseChanged(p, id, { expected: s.result.stdout }));
    },

    updatePrefs(patch: Partial<EditorPrefs>) {
      const before = startingCode(prefs.get());
      prefs.update((p) => ({ ...p, ...patch }));
      const after = startingCode(prefs.get());
      if (after !== before && problem.get().source === before) {
        edit({ source: after });
        revealInEditor(startPosition(after));
      }
    },

    resetSettings() {
      problem.update(withDefaultSettings);
    },

    setCursor(next: CursorState) {
      cursor.update((c) => {
        const scopes = sameScopes(next.scopes, c.scopes) ? c.scopes : next.scopes;
        return next.line === c.line && next.column === c.column && next.selected === c.selected && scopes === c.scopes
          ? c
          : { ...next, scopes };
      });
    },

    terminal,
  };
}

export type Workspace = ReturnType<typeof createWorkspace>;
