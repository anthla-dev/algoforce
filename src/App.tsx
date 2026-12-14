import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLANG, STANDARDS, api, freshProblem, isFresh, languageName, newCaseId, streamRun } from './api';
import { CaseCard } from './components/CaseCard';
import { CodeEditor, type Reveal } from './components/CodeEditor';
import { SettingsDialog } from './components/SettingsDialog';
import { TemplateDialog } from './components/TemplateDialog';
import { TerminalPanel } from './components/TerminalPanel';
import { LIMITS } from './judge/limits';
import { EDITOR_MIN_HEIGHT, TERMINAL_MIN_HEIGHT, loadLayout, saveLayout, type Layout } from './layout';
import { defaultTemplate, loadPrefs, savePrefs, startPosition, startingCode, type EditorPrefs } from './prefs';
import { createSaver, restoreProblem, type SaveStatus, type Workspace } from './storage';
import { focus as focusTerminal } from './terminal/session';
import { VerdictStrip } from './components/VerdictStrip';
import type { CaseState, CompileEvent, Diagnostic, DoneEvent, Problem, RunEvent, RunPhase, Standard, TestCase } from './types';
import { modKey } from './verdicts';

const startReveal = (source: string): Reveal | null => {
  const at = startPosition(source);
  return at && { ...at, nonce: Date.now() };
};

function fileName(name: string) {
  const base = name.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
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

export default function App({ workspace }: { workspace: Workspace }) {
  const [prefs, setPrefs] = useState<EditorPrefs>(loadPrefs);
  const [problem, setProblem] = useState<Problem>(() => {
    const fresh = freshProblem(startingCode(prefs));
    return restoreProblem(workspace.saved, fresh) ?? fresh;
  });
  const [saveStatus, setSaveStatus] = useState<SaveStatus>(workspace.available ? 'saved' : 'unavailable');
  const [saver] = useState(() => createSaver(workspace.available, setSaveStatus));
  const [cases, setCases] = useState<Record<string, CaseState>>({});
  const [runIds, setRunIds] = useState<string[]>([]);
  const [compile, setCompile] = useState<CompileEvent | null>(null);
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [summary, setSummary] = useState<DoneEvent | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [split, setSplit] = useState(56);
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const [reveal, setReveal] = useState<Reveal | null>(() =>
    problem.source === startingCode(prefs) ? startReveal(problem.source) : null);

  const problemRef = useRef(problem);
  problemRef.current = problem;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const casesRef = useRef(cases);
  casesRef.current = cases;
  const activeRun = useRef<{ id: string; close: () => void } | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const mainRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);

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

  const updateLayout = useCallback((patch: Partial<Layout>) => setLayout((l) => ({ ...l, ...patch })), []);

  useEffect(() => saveLayout(layout), [layout]);

  const terminalMaxHeight = useCallback(() => {
    const left = leftRef.current?.getBoundingClientRect().height ?? 600;
    return Math.max(TERMINAL_MIN_HEIGHT, left - EDITOR_MIN_HEIGHT);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        setLayout((l) => {
          if (!l.terminalOpen) requestAnimationFrame(() => focusTerminal());
          return { ...l, terminalOpen: !l.terminalOpen };
        });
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
  }, [run, download]);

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

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') saver.flush();
    };
    window.addEventListener('pagehide', saver.flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', saver.flush);
      document.removeEventListener('visibilitychange', onHidden);
      saver.flush();
    };
  }, [saver]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const rect = mainRef.current!.getBoundingClientRect();
    const move = (ev: PointerEvent) =>
      setSplit(Math.min(75, Math.max(30, ((ev.clientX - rect.left) / rect.width) * 100)));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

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
  const errors = compile?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;
  const warnings = compile?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0;

  return (
    <div className="app">
      <header className="bar">
        <div className="bar-problem">
          <button type="button" className="ghost" onClick={newProblem}>New problem</button>
          <input
            className="name"
            aria-label="Problem name"
            placeholder="Untitled problem"
            value={problem.name}
            onChange={(e) => update({ name: e.target.value })}
          />
          <select
            className="std"
            aria-label="C++ standard"
            title={`Compiled by ${CLANG} in your browser`}
            value={problem.std}
            onChange={(e) => update({ std: e.target.value as Standard })}
          >
            {STANDARDS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
          {saveStatus !== 'saved' && (
            <span className="save-warning" role="status" title={NOT_SAVED[saveStatus].detail}>
              {NOT_SAVED[saveStatus].label}
            </span>
          )}
        </div>

        <div className="bar-actions">
          <button type="button" className="ghost" onClick={download} title={`Downloads ${fileName(problem.name)} (${modKey}+S)`}>
            Download .cpp
          </button>
          <button type="button" className="ghost" onClick={() => setSettingsOpen(true)}>Settings</button>
          {busy ? (
            <button type="button" className="run stop" onClick={stop}>Stop</button>
          ) : (
            <button type="button" className="run" onClick={() => run('all')} title={`${modKey}+Enter`}>
              Run all cases
            </button>
          )}
        </div>
      </header>

      <div className="main" ref={mainRef} style={{ gridTemplateColumns: `${split}% 6px 1fr` }}>
        <div className="left" ref={leftRef}>
          <div className="editor">
            <CodeEditor
              path="main.cpp"
              language="cpp"
              value={problem.source}
              markers={markers}
              onChange={(source) => update({ source })}
              onRun={(mode) => run(mode)}
              onDownload={download}
              revealLine={reveal}
              prefs={prefs}
            />
          </div>
          {compile && (compile.output || !compile.ok) && (
            <details className={`compiler ${compile.ok ? '' : 'failed'}`} open={!compile.ok}>
              <summary>
                Compiler output
                <span className="muted">
                  {compile.ok ? (compile.cached ? ' cached build' : ` built in ${compile.time_ms} ms`) : ` ${compile.reason ?? 'failed'}`}
                  {errors > 0 && `, ${errors} error${errors > 1 ? 's' : ''}`}
                  {warnings > 0 && `, ${warnings} warning${warnings > 1 ? 's' : ''}`}
                </span>
              </summary>
              {compile.diagnostics.length > 0 && (
                <ul className="diags">
                  {compile.diagnostics.map((d, i) => (
                    <li key={i} className={d.severity}>
                      <button type="button" onClick={() => setReveal({ line: d.line, nonce: Date.now() })}>
                        Line {d.line}
                      </button>
                      <span>{d.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              <pre>{compile.output}</pre>
            </details>
          )}
          <TerminalPanel
            problem={problem}
            fontSize={prefs.fontSize}
            layout={layout}
            maxHeight={terminalMaxHeight}
            onLayout={updateLayout}
          />
        </div>

        <div className="divider" onPointerDown={startDrag} role="separator" aria-orientation="vertical" aria-label="Resize panels" />

        <aside className="right">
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
        </aside>
      </div>
      <SettingsDialog
        open={settingsOpen}
        problem={problem}
        prefs={prefs}
        onProblemChange={update}
        onPrefsChange={updatePrefs}
        onEditTemplate={() => setTemplateOpen(true)}
        onClose={() => setSettingsOpen(false)}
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
