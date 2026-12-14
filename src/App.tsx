import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLANG, STANDARDS, api, freshProblem, isFresh, languageName, newCaseId, standardLabel, streamRun } from './api';
import { CaseCard } from './components/CaseCard';
import { CodeEditor, type Reveal } from './components/CodeEditor';
import { SettingsDialog } from './components/SettingsDialog';
import { TemplateDialog } from './components/TemplateDialog';
import { Icon } from './components/Icon';
import { OutputView, problemCounts } from './components/OutputView';
import { StatusBar } from './components/StatusBar';
import { TerminalView } from './components/TerminalView';
import { Workbench } from './components/Workbench';
import { LIMITS } from './judge/limits';
import { areaOf, defaultLayout, loadLayout, reveal, saveLayout, sameLayout, setArea, type Layout, type ViewId } from './layout';
import { FilesView } from './components/FilesView';
import {
  closeTab, isCpp, loadTabs, nameProblem, nextInputName, openTab, renameTab, saveTabs, visibleTabs, type EditorTabs,
} from './tabs';
import { SOURCE } from './terminal/gpp';
import { MAX_FILES, fileRoom } from './terminal/limits';
import { fileText, hasFile } from './terminal/parse';
import { defaultPrefs, defaultTemplate, isDefaultPrefs, loadPrefs, savePrefs, startPosition, startingCode, type EditorPrefs } from './prefs';
import { createSaver, restoreProblem, savedAt, type SaveStatus, type Workspace } from './storage';
import { CPP } from './theme';
import * as session from './terminal/session';
import { VerdictStrip } from './components/VerdictStrip';
import type { CaseState, CompileEvent, Diagnostic, DoneEvent, Problem, RunEvent, RunPhase, Standard, TestCase } from './types';
import { modKey } from './verdicts';

const startReveal = (source: string): Reveal | null => {
  const at = startPosition(source);
  return at && { ...at, nonce: Date.now() };
};

function fileName(name: string) {
  const base = name.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100);
  return `${base || 'solution'}.cpp`;
}

const NOT_SAVED: Record<Exclude<SaveStatus, 'saved'>, { label: string; detail: string }> = {
  unavailable: {
    label: 'Not saved: browser storage is off',
    detail: 'This browser won’t let the site store data, so a reload starts over. Download your code before you leave.',
  },
  full: {
    label: 'Not saved: browser storage is full',
    detail: 'Your latest changes are too big to store. Shorten large test cases or free up space, and download your code before you leave.',
  },
  failed: {
    label: 'Not saved',
    detail: 'Your latest changes couldn’t be stored, so a reload might lose them. The next change tries again. Download your code to be safe.',
  },
};

const NO_MARKERS: Diagnostic[] = [];

export default function App({ workspace }: { workspace: Workspace }) {
  const [prefs, setPrefs] = useState<EditorPrefs>(loadPrefs);
  const [problem, setProblem] = useState<Problem>(() => {
    const fresh = freshProblem(startingCode(prefs));
    return restoreProblem(workspace.saved, fresh) ?? fresh;
  });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(workspace.available ? 'saved' : 'unavailable');
  const [saver] = useState(() => createSaver(workspace.available, setSaveStatus, savedAt(workspace.saved)));
  const [cases, setCases] = useState<Record<string, CaseState>>({});
  const [runIds, setRunIds] = useState<string[]>([]);
  const [compile, setCompile] = useState<CompileEvent | null>(null);
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [summary, setSummary] = useState<DoneEvent | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const [savedTabs, setTabs] = useState<EditorTabs>(loadTabs);
  const [editorFocus, setEditorFocus] = useState(0);
  const [problemNumber, setProblemNumber] = useState(0);
  const [editorReveal, setReveal] = useState<Reveal | null>(() =>
    problem.source === startingCode(prefs) ? startReveal(problem.source) : null);

  const problemRef = useRef(problem);
  problemRef.current = problem;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const casesRef = useRef(cases);
  casesRef.current = cases;
  const activeRun = useRef<{ id: string; close: () => void } | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const commit = useCallback((next: Problem) => {
    problemRef.current = next;
    setProblem(next);
    saver.schedule(next);
  }, [saver]);

  const update = useCallback((patch: Partial<Problem>) => commit({ ...problemRef.current, ...patch }), [commit]);

  const resetRun = useCallback(() => {
    activeRun.current?.close();
    activeRun.current = null;
    setCases({});
    setRunIds([]);
    setCompile(null);
    setSummary(null);
    setRunError(null);
    setPhase('idle');
  }, []);

  const newProblem = () => {
    if (!isFresh(problemRef.current, startingCode(prefsRef.current)) && !confirm('Start a new problem? This clears your code, test cases and settings for this problem.')) return;
    if (activeRun.current) api.cancelRun(activeRun.current.id).catch(() => {});
    resetRun();
    const next = freshProblem(startingCode(prefsRef.current));
    commit(next);
    session.newProblem();
    setTabs({ open: [], active: SOURCE });
    setProblemNumber((n) => n + 1);
    setReveal(startReveal(next.source));
  };

  const download = useCallback(() => {
    const p = problemRef.current;
    const url = URL.createObjectURL(new Blob([p.source], { type: 'text/x-c++src' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName(p.name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const handleEvent = useCallback((runId: string, ev: RunEvent) => {
    if (activeRun.current?.id !== runId) return;
    switch (ev.type) {
      case 'compile':
        setCompile(ev);
        if (!ev.ok) setLayout((l) => reveal(l, 'output'));
        if (ev.ok) setPhase('running');
        break;
      case 'case_start':
        setCases((c) => ({ ...c, [ev.id]: { status: 'running' } }));
        break;
      case 'case':
        setCases((c) => ({ ...c, [ev.result.id]: { status: 'done', result: ev.result } }));
        break;
      case 'done':
        setSummary(ev);
        setPhase('done');
        activeRun.current = null;
        if (ev.verdict === 'CE') {
          setCases((c) => {
            const next = { ...c };
            for (const [id, s] of Object.entries(next)) {
              if (s.status !== 'done') next[id] = { status: 'done', result: { id, verdict: 'CE', reason: '' } };
            }
            return next;
          });
        }
        break;
      case 'error':
        setRunError(ev.message);
        setPhase('done');
        activeRun.current = null;
        break;
    }
  }, []);

  const run = useCallback(async (which: 'all' | 'failing' | string) => {
    const p = problemRef.current;
    let tests = p.tests;
    if (which === 'failing') {
      const failing = tests.filter((t) => {
        const s = casesRef.current[t.id];
        return !(s?.status === 'done' && s.result.verdict === 'AC');
      });
      tests = failing.length ? failing : tests;
    } else if (which !== 'all') {
      tests = tests.filter((t) => t.id === which);
    }
    if (!tests.length) return;

    if (activeRun.current) {
      api.cancelRun(activeRun.current.id).catch(() => {});
      activeRun.current.close();
      activeRun.current = null;
    }
    setCompile(null);
    setSummary(null);
    setRunError(null);
    setPhase('compiling');
    setLayout((l) => reveal(l, 'cases'));
    setRunIds(tests.map((t) => t.id));
    setCases((prev) => {
      const next = { ...prev };
      for (const t of tests) next[t.id] = { status: 'queued' };
      return next;
    });
    try {
      const { run_id } = await api.startRun({
        std: p.std,
        source: p.source,
        tests: tests.map((t) => ({ id: t.id, input: t.input, expected: t.expected })),
        time_limit_ms: p.time_limit_ms,
        memory_limit_mb: p.memory_limit_mb,
        checker: p.checker,
        eps: p.eps,
      });
      activeRun.current = { id: run_id, close: () => {} };
      activeRun.current.close = streamRun(run_id, (ev) => handleEvent(run_id, ev));
    } catch (e) {
      setRunError(e instanceof Error ? e.message : String(e));
      setPhase('done');
      setCases((prev) => {
        const next = { ...prev };
        for (const t of tests) delete next[t.id];
        return next;
      });
    }
  }, [handleEvent]);

  const stop = useCallback(() => {
    if (activeRun.current) api.cancelRun(activeRun.current.id).catch(() => {});
  }, []);

  useEffect(() => saveLayout(layout), [layout]);
  useEffect(() => saveTabs(savedTabs), [savedTabs]);
  const tabs = visibleTabs(savedTabs, problem.files);
  const activeFile = tabs.active;
  const fileNames = useMemo(() => [SOURCE, ...Object.keys(problem.files)], [problem.files]);

  useEffect(() => {
    if (workspace.fromBackup) saver.schedule(problemRef.current);
  }, [workspace, saver]);

  const setFile = useCallback((name: string, text: string | null) => {
    const files = { ...problemRef.current.files };
    if (text === null) delete files[name];
    else {
      const room = fileRoom(files, name);
      files[name] = text.length > room ? text.slice(0, room) : text;
    }
    update({ files });
  }, [update]);

  const openFile = useCallback((name: string) => {
    setTabs((t) => openTab(t, name));
    setEditorFocus((n) => n + 1);
  }, []);

  const newFile = useCallback(() => {
    const files = problemRef.current.files;
    if (Object.keys(files).length >= MAX_FILES) return;
    const name = nextInputName(files);
    setFile(name, '');
    openFile(name);
  }, [setFile, openFile]);

  const renameFile = useCallback((from: string, to: string) => {
    const files = problemRef.current.files;
    if (!hasFile(files, from) || nameProblem(to, files, from)) return;
    update({ files: Object.fromEntries(Object.entries(files).map(([n, text]) => [n === from ? to : n, text])) });
    setTabs((t) => renameTab(t, from, to));
  }, [update]);

  const deleteFile = useCallback((name: string) => {
    const text = fileText(problemRef.current.files, name);
    if (text === undefined) return;
    if (text.trim() && !confirm(`Delete ${name}? It can't be brought back.`)) return;
    setFile(name, null);
    setTabs((t) => closeTab(t, name));
  }, [setFile]);

  const bridge = useMemo<session.Bridge>(() => ({
    source: () => problemRef.current.source,
    std: () => problemRef.current.std,
    memoryMb: () => problemRef.current.memory_limit_mb,
    files: () => problemRef.current.files,
    setFile,
    openFile,
  }), [setFile, openFile]);

  const jumpTo = useCallback((line: number) => {
    setTabs((t) => openTab(t, SOURCE));
    setReveal({ line, nonce: Date.now() });
  }, []);

  const focusTerminal = useCallback(() => {
    void session.start(bridge, prefsRef.current.fontSize).then(() => requestAnimationFrame(() => {
      session.fit();
      session.focus();
    }));
  }, [bridge]);

  const showView = useCallback((view: ViewId) => {
    setLayout((l) => reveal(l, view));
    if (view === 'terminal') focusTerminal();
  }, [focusTerminal]);

  const resetLayout = useCallback(() => setLayout(defaultLayout()), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        const l = layoutRef.current;
        const id = areaOf(l, 'terminal');
        if (l[id].open && l[id].active === 'terminal') setLayout(setArea(l, id, { open: false }));
        else showView('terminal');
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        void run(e.shiftKey ? 'failing' : 'all');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        download();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run, download, showView]);

  const updateCase = (id: string, patch: Partial<TestCase>) =>
    update({ tests: problemRef.current.tests.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

  const addCase = () => {
    const id = newCaseId();
    update({ tests: [...problemRef.current.tests, { id, input: '', expected: '' }] });
    requestAnimationFrame(() => cardRefs.current[id]?.scrollIntoView({ block: 'nearest' }));
  };

  const removeCase = (id: string) => {
    update({ tests: problemRef.current.tests.filter((t) => t.id !== id) });
    setCases((c) => {
      const next = { ...c };
      delete next[id];
      return next;
    });
  };

  const copyOutputToExpected = (id: string) => {
    const s = cases[id];
    if (s?.status === 'done' && s.result.stdout !== undefined) updateCase(id, { expected: s.result.stdout });
  };

  const updatePrefs = (patch: Partial<EditorPrefs>) => {
    const before = startingCode(prefsRef.current);
    const next = { ...prefsRef.current, ...patch };
    prefsRef.current = next;
    setPrefs(next);
    const after = startingCode(next);
    if (after !== before && problemRef.current.source === before) {
      update({ source: after });
      setReveal(startReveal(after));
    }
  };

  useEffect(() => savePrefs(prefs), [prefs]);

  const resetEditorSettings = () => {
    if (prefsRef.current.template !== null && !confirm('Reset the editor settings? Your custom template is replaced by the default one.')) return;
    updatePrefs(defaultPrefs());
  };

  const defaults = freshProblem('');
  const problemSettingsAreDefault = (['time_limit_ms', 'memory_limit_mb', 'checker', 'eps'] as const).every((k) => problem[k] === defaults[k]);
  const resetProblemSettings = () => update({
    time_limit_ms: defaults.time_limit_ms,
    memory_limit_mb: defaults.memory_limit_mb,
    checker: defaults.checker,
    eps: defaults.eps,
  });

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') saver.hide();
    };
    window.addEventListener('pagehide', saver.hide);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', saver.hide);
      document.removeEventListener('visibilitychange', onHidden);
      saver.flush();
    };
  }, [saver]);

  const markers = useMemo<Diagnostic[]>(() => {
    const out = [...(compile?.diagnostics ?? [])];
    const firstRuntime = problem.tests
      .map((t) => cases[t.id])
      .find((s) => s?.status === 'done' && s.result.diagnostics?.length);
    if (firstRuntime?.status === 'done') out.push(...(firstRuntime.result.diagnostics ?? []));
    return out;
  }, [compile, cases, problem.tests]);

  const busy = phase === 'compiling' || phase === 'running';
  const firstError = compile?.diagnostics.find((d) => d.severity === 'error');
  const compileSummary = compile && !compile.ok
    ? (firstError ? `Line ${firstError.line}: ${firstError.message}` : compile.reason)
    : null;
  const { errors, warnings } = problemCounts(compile);

  const checkName = (name: string, current: string) => nameProblem(name, problem.files, current);

  const renderView = (view: ViewId, visible: boolean) => {
    if (view === 'files') {
      return (
        <FilesView
          files={problem.files}
          active={activeFile}
          onOpen={openFile}
          onRename={renameFile}
          onDelete={deleteFile}
          check={checkName}
        />
      );
    }
    if (view === 'output') return <OutputView compile={compile} onJump={jumpTo} />;
    if (view === 'terminal') return <TerminalView visible={visible} fontSize={prefs.fontSize} bridge={bridge} />;
    return (
      <>
        <div className="cases-toolbar">
          {busy ? (
            <button type="button" className="run stop" onClick={stop}><Icon name="debug-stop" />Stop</button>
          ) : (
            <button type="button" className="run" onClick={() => run('all')} title={`${modKey}+Enter`}>
              <Icon name="play" />Run all cases
            </button>
          )}
          <span className="toolbar-hint">{modKey}+Enter</span>
        </div>
        <VerdictStrip
          tests={problem.tests}
          cases={cases}
          runIds={runIds}
          phase={phase}
          summary={summary}
          compileReason={compileSummary}
          languageName={languageName(problem.std)}
          error={runError}
        />
        <div className="cases">
          {problem.tests.map((t, i) => (
            <CaseCard
              key={t.id}
              ref={(el) => { cardRefs.current[t.id] = el; }}
              index={i}
              test={t}
              state={cases[t.id]}
              canRemove={problem.tests.length > 1}
              onChange={(patch) => updateCase(t.id, patch)}
              onRemove={() => removeCase(t.id)}
              onRun={() => run(t.id)}
              onUseOutput={() => copyOutputToExpected(t.id)}
            />
          ))}
          <div className="cases-foot">
            <button
              type="button"
              className="ghost"
              onClick={addCase}
              disabled={problem.tests.length >= LIMITS.maxCases}
              title={problem.tests.length >= LIMITS.maxCases ? `A problem can have at most ${LIMITS.maxCases} cases` : undefined}
            >
              Add case
            </button>
          </div>
        </div>
      </>
    );
  };

  const viewActions = (view: ViewId) => {
    if (view === 'files') {
      const full = Object.keys(problem.files).length >= MAX_FILES;
      return (
        <button type="button" className="area-action" onClick={newFile} disabled={full}
          title={full ? `A problem can have at most ${MAX_FILES} files` : 'New file'} aria-label="New file">
          <Icon name="new-file" />
        </button>
      );
    }
    if (view === 'terminal') {
      return (
        <button type="button" className="area-action" onClick={session.clear} title="Clear" aria-label="Clear the terminal">
          <Icon name="clear-all" />
        </button>
      );
    }
    if (view === 'cases') {
      return (
        <button type="button" className="area-action" onClick={addCase} disabled={problem.tests.length >= LIMITS.maxCases} title="New test case" aria-label="New test case">
          <Icon name="add" />
        </button>
      );
    }
    return null;
  };

  const badge = (view: ViewId) => view === 'output' && errors + warnings > 0 && (
    <span className={`panel-count ${errors ? 'error' : 'warning'}`} aria-label={`${errors + warnings} ${errors ? 'problems' : 'warnings'}`}>
      {errors + warnings}
    </span>
  );

  return (
    <div className="app">
      <header className="titlebar">
        <div className="title-group">
          <button type="button" className="tb-button" onClick={newProblem} title="Start a new problem">
            <Icon name="new-file" />New problem
          </button>
          <select
            className="std"
            aria-label="C++ standard"
            title={`Compiled by ${CLANG} in your browser`}
            value={problem.std}
            onChange={(e) => update({ std: e.target.value as Standard })}
          >
            {STANDARDS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          <input
            className="name"
            aria-label="Problem name"
            placeholder="Untitled problem"
            value={problem.name}
            onChange={(e) => update({ name: e.target.value })}
          />
          {saveStatus !== 'saved' && (
            <span className="save-warning" role="status" title={NOT_SAVED[saveStatus].detail}>
              <Icon name="warning" />{NOT_SAVED[saveStatus].label}
            </span>
          )}
        </div>

        <div className="title-group">
          <button type="button" className="tb-button" onClick={download} title={`Downloads ${fileName(problem.name)} (${modKey}+S)`}>
            <Icon name="desktop-download" />Download .cpp
          </button>
          <button type="button" className="tb-button" onClick={() => setSettingsOpen(true)}>
            <Icon name="gear" />Settings
          </button>
        </div>
      </header>

      <Workbench
        layout={layout}
        onLayout={setLayout}
        onResetLayout={resetLayout}
        onShowView={showView}
        renderView={renderView}
        actions={viewActions}
        badge={badge}
        editorTabs={{
          tabs: [SOURCE, ...tabs.open],
          active: activeFile,
          onSelect: openFile,
          onClose: (name) => setTabs((t) => closeTab(t, name)),
          onNew: newFile,
          canCreate: Object.keys(problem.files).length < MAX_FILES,
          check: checkName,
          onRename: renameFile,
        }}
        editor={(
          <CodeEditor
            path={activeFile}
            files={fileNames}
            problem={problemNumber}
            language={isCpp(activeFile) ? CPP : 'plaintext'}
            value={activeFile === SOURCE ? problem.source : fileText(problem.files, activeFile) ?? ''}
            markers={activeFile === SOURCE ? markers : NO_MARKERS}
            onChange={(text) => (activeFile === SOURCE ? update({ source: text }) : setFile(activeFile, text))}
            onRun={(mode) => run(mode)}
            onDownload={download}
            revealLine={editorReveal}
            prefs={prefs}
            trackCursor
            focusRequest={editorFocus}
          />
        )}
      />

      <StatusBar
        compile={compile}
        phase={phase}
        summary={summary}
        runError={runError}
        runIds={runIds}
        cases={cases}
        caseNumber={(id) => problem.tests.findIndex((t) => t.id === id) + 1}
        language={isCpp(activeFile) ? standardLabel(problem.std) : 'Plain Text'}
        tabSize={prefs.tabSize}
        onShowOutput={() => showView('output')}
        onShowCases={() => showView('cases')}
      />

      <SettingsDialog
        open={settingsOpen}
        problem={problem}
        prefs={prefs}
        onProblemChange={update}
        onPrefsChange={updatePrefs}
        onEditTemplate={() => setTemplateOpen(true)}
        onClose={() => setSettingsOpen(false)}
        problemIsDefault={problemSettingsAreDefault}
        prefsAreDefault={isDefaultPrefs(prefs)}
        layoutIsDefault={sameLayout(layout, defaultLayout())}
        onResetProblem={resetProblemSettings}
        onResetEditor={resetEditorSettings}
        onResetLayout={resetLayout}
      />
      <TemplateDialog
        open={templateOpen}
        value={startingCode(prefs)}
        defaultValue={defaultTemplate(prefs.tabSize)}
        prefs={prefs}
        onSave={(template) => updatePrefs({ template })}
        onClose={() => setTemplateOpen(false)}
      />
    </div>
  );
}
