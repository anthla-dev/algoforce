import type { CaseState, DoneEvent, RunPhase, TestCase } from '../types';
import { VERDICTS, formatMemory, formatTime, modKey, tone } from '../verdicts';

interface Props {
  tests: TestCase[];
  cases: Record<string, CaseState>;
  runIds: string[];
  phase: RunPhase;
  summary: DoneEvent | null;
  compileReason: string | null;
  languageName: string;
  error: string | null;
  onJump: (id: string) => void;
}

function headline({ tests, cases, runIds, phase, summary, compileReason, languageName, error }: Props) {
  if (error) return { tone: 'ie', title: 'Run failed', sub: error };
  if (phase === 'compiling') return { tone: 'pending', title: 'Compiling', sub: languageName };
  if (phase === 'running') {
    const finished = runIds.filter((id) => cases[id]?.status === 'done').length;
    const total = runIds.length;
    return { tone: 'pending', title: `Running case ${Math.min(finished + 1, total)} of ${total}`, sub: languageName };
  }
  if (phase === 'done' && summary) {
    const stats = `${summary.passed} of ${summary.total} accepted. Slowest ${formatTime(summary.max_time_ms)}, peak ${formatMemory(summary.max_memory_kb)}.`;
    if (summary.verdict === 'CE') return { tone: 'ce', title: 'Compilation error', sub: compileReason ?? 'See the compiler output below the editor.' };
    if (summary.verdict === 'AC') return { tone: 'ac', title: 'Accepted', sub: stats };
    if (summary.verdict === 'RAN') return { tone: 'ran', title: 'Finished', sub: `${stats} Cases without expected output were only run.` };
    if (summary.verdict === 'SKIP') return { tone: 'skip', title: 'Stopped', sub: 'The run was cancelled.' };
    const n = tests.findIndex((t) => t.id === summary.first_failed) + 1;
    return { tone: tone(summary.verdict), title: `${VERDICTS[summary.verdict].label} on case ${n}`, sub: stats };
  }
  return { tone: 'idle', title: 'Not run yet', sub: `${modKey}+Enter runs every case. ${modKey}+Shift+Enter reruns the ones that failed.` };
}

export function VerdictStrip(props: Props) {
  const { tests, cases, onJump } = props;
  const h = headline(props);
  return (
    <div className={`strip tone-${h.tone}`}>
      <div className="strip-text" aria-live="polite">
        <h2>{h.title}</h2>
        <p>{h.sub}</p>
      </div>
      <ol className="tiles" aria-label="Cases">
        {tests.map((t, i) => {
          const s = cases[t.id];
          const r = s?.status === 'done' ? s.result : null;
          const cls = r ? `tone-${tone(r.verdict)}` : s ? `state-${s.status}` : 'state-idle';
          const label = r ? VERDICTS[r.verdict].label : s?.status === 'running' ? 'Running' : s ? 'Queued' : 'Not run';
          return (
            <li key={t.id}>
              <button type="button" className={`tile ${cls}`} onClick={() => onJump(t.id)} title={`Case ${i + 1}: ${label}`}>
                <span className="n">{i + 1}</span>
                <span className="v">{r ? VERDICTS[r.verdict].short : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
