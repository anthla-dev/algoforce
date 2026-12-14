import { useCursor } from '../cursor';
import type { CaseState, CompileEvent, DoneEvent, RunPhase } from '../core/types';
import { VERDICTS } from '../core/verdicts';
import { Icon, type IconName } from './Icon';

interface Props {
  compile: CompileEvent | null;
  phase: RunPhase;
  summary: DoneEvent | null;
  runError: string | null;
  runIds: string[];
  cases: Record<string, CaseState>;
  caseNumber: (id: string | null) => number;
  language: string;
  tabSize: number;
  onShowOutput: () => void;
  onShowCases: () => void;
}

function testStatus({ phase, summary, runError, runIds, cases, caseNumber }: Props): { icon: IconName; text: string; tone?: string } {
  if (runError) return { icon: 'error', text: 'Run failed', tone: 'error' };
  if (phase === 'compiling') return { icon: 'loading', text: 'Compiling' };
  if (phase === 'running') {
    const finished = runIds.filter((id) => cases[id]?.status === 'done').length;
    return { icon: 'loading', text: `Running case ${Math.min(finished + 1, runIds.length)} of ${runIds.length}` };
  }
  if (!summary) return { icon: 'beaker', text: 'Not run yet' };
  const counts = `${summary.passed}/${summary.total}`;
  switch (summary.verdict) {
    case 'AC': return { icon: 'pass', text: `${counts} accepted`, tone: 'ok' };
    case 'RAN': return { icon: 'check', text: `Finished, ${counts} accepted` };
    case 'SKIP': return { icon: 'circle-slash', text: `Stopped, ${counts} accepted` };
    case 'CE': return { icon: 'error', text: 'Compilation error', tone: 'error' };
    default: return { icon: 'error', text: `${VERDICTS[summary.verdict].label} on case ${caseNumber(summary.first_failed)}`, tone: 'error' };
  }
}

function Position({ tabSize, language }: { tabSize: number; language: string }) {
  const { line, column, selected } = useCursor();
  return (
    <>
      <span className="status-item">Ln {line}, Col {column}{selected > 0 && ` (${selected} selected)`}</span>
      <span className="status-item">Spaces: {tabSize}</span>
      <span className="status-item">UTF-8</span>
      <span className="status-item">LF</span>
      <span className="status-item">{language}</span>
    </>
  );
}

export function StatusBar(props: Props) {
  const { compile, onShowOutput, onShowCases } = props;
  const errors = compile?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;
  const warnings = compile?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0;
  const test = testStatus(props);
  return (
    <footer className="status-bar">
      <div className="status-side">
        <button type="button" className="status-item" onClick={onShowOutput} title="Show the compiler output" aria-label={`${errors} errors, ${warnings} warnings. Show the compiler output`}>
          <Icon name="error" /> {errors} <Icon name="warning" /> {warnings}
        </button>
        <button type="button" className={`status-item${test.tone ? ` status-${test.tone}` : ''}`} onClick={onShowCases} title="Show the test cases">
          <Icon name={test.icon} className={test.icon === 'loading' ? 'spin' : ''} /> {test.text}
        </button>
      </div>
      <div className="status-side">
        <Position tabSize={props.tabSize} language={props.language} />
      </div>
    </footer>
  );
}
