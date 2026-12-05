import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, streamRun, streamServerEvents } from './api';
import { CaseCard } from './components/CaseCard';
import { CodeEditor } from './components/CodeEditor';
import { VerdictStrip } from './components/VerdictStrip';
import type {
  CaseState, Checker, CompileEvent, Diagnostic, DoneEvent, Language, Problem, ProblemSummary, RunEvent,
  RunPhase, TestCase,
} from './types';
import { modKey } from './verdicts';

type SaveState = 'saved' | 'saving' | 'unsaved' | 'error';

const CHECKERS: { id: Checker; label: string }[] = [
  { id: 'tokens', label: 'Tokens (whitespace ignored)' },
  { id: 'tokens_ci', label: 'Tokens, ignore case' },
  { id: 'float', label: 'Numbers with tolerance' },
  { id: 'lines', label: 'Lines, ignore trailing spaces' },
  { id: 'exact', label: 'Exact' },
];

const newCaseId = () => Math.random().toString(36).slice(2, 14);

function readSplit(): number {
  try {
    return Number(localStorage.getItem('cfide.split')) || 56;
  } catch {
    return 56;
  }
}

export default function App() {
  const [languages, setLanguages] = useState<Language[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [cases, setCases] = useState<Record<string, CaseState>>({});
  const [runIds, setRunIds] = useState<string[]>([]);
  const [compile, setCompile] = useState<CompileEvent | null>(null);
  const [phase, setPhase] = useState<RunPhase>('idle');
  const [summary, setSummary] = useState<DoneEvent | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [notice, setNotice] = useState<string | null>(null);
  const [split, setSplit] = useState(readSplit);
  const [reveal, setReveal] = useState<{ line: number; nonce: number } | null>(null);

  const problemRef = useRef(problem);
  problemRef.current = problem;
  const casesRef = useRef(cases);
  casesRef.current = cases;
  const dirty = useRef(false);
  const activeRun = useRef<{ id: string; close: () => void } | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const mainRef = useRef<HTMLDivElement>(null);

  const language = languages.find((l) => l.id === problem?.language) ?? null;

  // ---------------------------------------------------------------- persistence

  const save = useCallback(async () => {
    const p = problemRef.current;
    if (!p || !dirty.current) return;
    dirty.current = false;
    setSaveState('saving');
    try {
      const { id, ...body } = p;
      await api.saveProblem(id, body);
      setSaveState(dirty.current ? 'unsaved' : 'saved');
      setProblems((list) => list.map((x) => (x.id === id ? { ...x, name: p.name, tests: p.tests.length } : x)));
    } catch {
      dirty.current = true;
      setSaveState('error');
    }
  }, []);

  useEffect(() => {
    if (!problem || !dirty.current) return;
    const t = setTimeout(save, 600);
    return () => clearTimeout(t);
  }, [problem, save]);

  const update = useCallback((patch: Partial<Problem>) => {
    const current = problemRef.current;
    if (!current) return;
    // Update the ref now, not on the next render: a run started by a keystroke
    // right after an edit must see that edit.
    const next = { ...current, ...patch };
    problemRef.current = next;
    setProblem(next);
    dirty.current = true;
    setSaveState('unsaved');
  }, []);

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

  const openProblem = useCallback(async (id: number) => {
    await save();
    const p = await api.problem(id);
    resetRun();
    problemRef.current = p;
    setProblem(p);
    dirty.current = false;
    setSaveState('saved');
    api.putSettings({ last_problem: id }).catch(() => {});
  }, [save, resetRun]);

  const createProblem = useCallback(async () => {
    await save();
    const p = await api.createProblem({ name: 'Untitled problem' });
    setProblems(await api.problems());
    await openProblem(p.id);
  }, [save, openProblem]);

  useEffect(() => {
    (async () => {
      const [langs, list, s] = await Promise.all([api.languages(), api.problems(), api.settings()]);
      setLanguages(langs);
      setProblems(list);
      setSettings(s);
      const last = list.find((p) => p.id === s.last_problem)?.id ?? list[0]?.id;
      if (last !== undefined) await openProblem(last);
      else await createProblem();
    })().catch((e) => setLoadError(String(e?.message ?? e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Problems sent by Competitive Companion open automatically.
  useEffect(() => streamServerEvents(async (ev) => {
    if (ev.type !== 'problem_imported' || ev.id === undefined) return;
    setProblems(await api.problems());
    await openProblem(ev.id);
    setNotice(`Imported "${ev.name}" from Competitive Companion`);
  }), [openProblem]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  // ----------------------------------------------------------------------- runs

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
    if (!p?.language) return;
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
    void save();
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
        language: p.language,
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
  }, [save, handleEvent]);

  const stop = useCallback(() => {
    if (activeRun.current) api.cancelRun(activeRun.current.id).catch(() => {});
  }, []);

  // Global shortcuts for when focus is outside the editor.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        void run(e.shiftKey ? 'failing' : 'all');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run, save]);

  // ---------------------------------------------------------------- case edits

  const updateCase = (id: string, patch: Partial<TestCase>) =>
    update({ tests: problemRef.current!.tests.map((t) => (t.id === id ? { ...t, ...patch } : t)) });

  const addCase = () => {
    const id = newCaseId();
    update({ tests: [...problemRef.current!.tests, { id, input: '', expected: '' }] });
    requestAnimationFrame(() => cardRefs.current[id]?.scrollIntoView({ block: 'nearest' }));
  };

  const removeCase = (id: string) => {
    update({ tests: problemRef.current!.tests.filter((t) => t.id !== id) });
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

  // --------------------------------------------------------------- languages

  const templateFor = (lang: Language) => {
    const custom = settings[`template:${lang.id}`];
    return typeof custom === 'string' ? custom : lang.template;
  };

  const changeLanguage = (id: string) => {
    const next = languages.find((l) => l.id === id);
    if (!next || !problem) return;
    const prev = language;
    // Swap in the new language's template only if the editor still holds the old one.
    const untouched = !problem.source.trim() || (prev !== null && problem.source === templateFor(prev));
    update({ language: id, ...(untouched ? { source: templateFor(next) } : {}) });
    api.putSettings({ default_language: id }).then(setSettings).catch(() => {});
  };

  const saveTemplate = async () => {
    if (!problem || !language) return;
    setSettings(await api.putSettings({ [`template:${language.id}`]: problem.source }));
    setNotice(`Saved as the template for ${language.name}`);
  };

  // ------------------------------------------------------------------- layout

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

  useEffect(() => {
    try {
      localStorage.setItem('cfide.split', String(split));
    } catch {
      /* storage unavailable */
    }
  }, [split]);

  const markers = useMemo<Diagnostic[]>(() => {
    const out = [...(compile?.diagnostics ?? [])];
    const firstRuntime = problem?.tests
      .map((t) => cases[t.id])
      .find((s) => s?.status === 'done' && s.result.diagnostics?.length);
    if (firstRuntime?.status === 'done') out.push(...(firstRuntime.result.diagnostics ?? []));
    return out;
  }, [compile, cases, problem?.tests]);

  if (loadError) {
    return (
      <div className="fatal">
        <h1>Can't reach the judge</h1>
        <p>{loadError}</p>
        <p>Start the backend with <code>python -m app</code> in <code>backend/</code>, then reload this page.</p>
      </div>
    );
  }
  if (!problem) return <div className="fatal"><p>Loading…</p></div>;

  const busy = phase === 'compiling' || phase === 'running';
  const firstError = compile?.diagnostics.find((d) => d.severity === 'error');
  const compileSummary = compile && !compile.ok
    ? (firstError ? `Line ${firstError.line}: ${firstError.message}` : compile.reason)
    : null;
  const errors = compile?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;
  const warnings = compile?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0;
  const ext = language?.monaco === 'python' ? 'py' : language?.monaco === 'java' ? 'java' : 'cpp';

  return (
    <div className="app">
      <header className="bar">
        <div className="bar-problem">
          <select
            aria-label="Open problem"
            value={problem.id}
            onChange={(e) => openProblem(Number(e.target.value))}
          >
            {problems.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <button type="button" className="ghost" onClick={createProblem}>New problem</button>
          <input
            className="name"
            aria-label="Problem name"
            value={problem.name}
            onChange={(e) => update({ name: e.target.value })}
          />
          {problem.url && (
            <a className="ghost link" href={problem.url} target="_blank" rel="noreferrer">Statement</a>
          )}
          <span className={`save ${saveState}`}>
            {{ saved: 'Saved', saving: 'Saving', unsaved: 'Edited', error: 'Not saved, retrying on next edit' }[saveState]}
          </span>
        </div>

        <div className="bar-limits">
          <label>
            <span>Time</span>
            <input type="number" min={100} max={30000} step={100} value={problem.time_limit_ms}
              onChange={(e) => update({ time_limit_ms: Number(e.target.value) || 1000 })} />
            <span className="unit">ms</span>
          </label>
          <label>
            <span>Memory</span>
            <input type="number" min={16} max={4096} step={16} value={problem.memory_limit_mb}
              onChange={(e) => update({ memory_limit_mb: Number(e.target.value) || 256 })} />
            <span className="unit">MB</span>
          </label>
          <label>
            <span>Compare</span>
            <select value={problem.checker} onChange={(e) => update({ checker: e.target.value as Checker })}>
              {CHECKERS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </label>
          {problem.checker === 'float' && (
            <label>
              <span>Tolerance</span>
              <input className="eps" type="number" step="any" min={0} value={problem.eps}
                onChange={(e) => update({ eps: Number(e.target.value) || 1e-6 })} />
            </label>
          )}
          <label>
            <span>Language</span>
            <select value={problem.language ?? ''} onChange={(e) => changeLanguage(e.target.value)}>
              {languages.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          {busy ? (
            <button type="button" className="run stop" onClick={stop}>Stop</button>
          ) : (
            <button type="button" className="run" onClick={() => run('all')} title={`${modKey}+Enter`}>
              Run all cases
            </button>
          )}
        </div>
      </header>

      {notice && <div className="notice" role="status">{notice}</div>}
      {problem.interactive && (
        <div className="notice warn">This problem is interactive. Interactive judging isn't supported yet, so results here won't be meaningful.</div>
      )}

      <div className="main" ref={mainRef} style={{ gridTemplateColumns: `${split}% 6px 1fr` }}>
        <div className="left">
          <div className="editor">
            <CodeEditor
              path={`problem-${problem.id}.${ext}`}
              language={language?.monaco ?? 'cpp'}
              value={problem.source}
              markers={markers}
              onChange={(source) => update({ source })}
              onRun={(mode) => run(mode)}
              onSave={() => void save()}
              revealLine={reveal}
            />
          </div>
          <footer className="editor-foot">
            <span className="cmd" title={language?.compile ?? language?.run}>
              {language?.compile ?? language?.run ?? 'No language available'}
            </span>
            {language && (
              <span className="foot-actions">
                <button type="button" className="ghost" onClick={saveTemplate}>Save as template</button>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    if (confirm('Replace the code in the editor with your template?')) update({ source: templateFor(language) });
                  }}
                >
                  Insert template
                </button>
              </span>
            )}
          </footer>
          {language?.notes && <p className="lang-note">{language.notes}</p>}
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
            languageName={language?.name ?? ''}
            error={runError}
            onJump={(id) => cardRefs.current[id]?.scrollIntoView({ block: 'start' })}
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
              <button type="button" className="ghost" onClick={addCase}>Add case</button>
              <button
                type="button"
                className="ghost danger"
                onClick={async () => {
                  if (!confirm(`Delete "${problem.name}" and its cases?`)) return;
                  await api.deleteProblem(problem.id);
                  dirty.current = false;
                  const list = await api.problems();
                  setProblems(list);
                  if (list.length) await openProblem(list[0].id);
                  else await createProblem();
                }}
              >
                Delete problem
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
