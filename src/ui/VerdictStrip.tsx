import { formatMemory, formatTime } from '../core/format';
import type { TestCase } from '../core/problem';
import type { CaseState, RunPhase, RunSummary } from '../core/run';
import { VERDICT_LABELS, verdictTone } from '../core/verdicts';
import { MOD_KEY } from '../services/platform';

interface Props {
  tests: TestCase[];
  cases: Record<string, CaseState>;
  runIds: string[];
  phase: RunPhase;
  summary: RunSummary | null;
  compileReason: string | null;
  languageName: string;
  error: string | null;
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
    const stats = `${summary.passed} of ${summary.total} accepted. Slowest ${formatTime(summary.maxTimeMs)}, peak ${formatMemory(summary.maxMemoryKb)}.`;
    if (summary.verdict === 'CE') return { tone: 'ce', title: 'Compilation error', sub: compileReason ?? 'See the compiler output below the editor.' };
    if (summary.verdict === 'AC') return { tone: 'ac', title: 'Accepted', sub: stats };
    if (summary.verdict === 'RAN') return { tone: 'ran', title: 'Finished', sub: `${stats} Cases without expected output were only run.` };
    if (summary.verdict === 'SKIP') return { tone: 'skip', title: 'Stopped', sub: `${stats} The run stopped before every case finished.` };
    const n = tests.findIndex((t) => t.id === summary.firstFailed) + 1;
    return { tone: verdictTone(summary.verdict), title: `${VERDICT_LABELS[summary.verdict]} on case ${n}`, sub: stats };
  }
  return { tone: 'idle', title: 'Not run yet', sub: `${MOD_KEY}+Enter runs every case. ${MOD_KEY}+Shift+Enter reruns the ones that failed.` };
}

const keepLastWordsTogether = (text: string) => text.replace(/ (\S+)$/, '\u00a0$1');

export function VerdictStrip(props: Props) {
  const h = headline(props);
  return (
    <div className="strip-wrap">
      <div className={`strip tone-${h.tone}`} aria-live="polite">
        <h2>{h.title}</h2>
        <p>{keepLastWordsTogether(h.sub)}</p>
      </div>
    </div>
  );
}
