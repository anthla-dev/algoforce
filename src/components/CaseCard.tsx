import { MAX_CASE_CHARS } from '../terminal/limits';
import { forwardRef } from 'react';
import type { CaseState, TestCase } from '../types';
import { VERDICTS, formatMemory, formatTime, tone } from '../verdicts';
import { DiffView } from './DiffView';

interface Props {
  index: number;
  test: TestCase;
  state?: CaseState;
  canRemove: boolean;
  onChange: (patch: Partial<TestCase>) => void;
  onRemove: () => void;
  onRun: () => void;
  onUseOutput: () => void;
}

function rowsFor(text: string | null) {
  const lines = (text ?? '').split('\n').length;
  return Math.min(10, Math.max(2, lines));
}

/** Shown once a field is big enough that its size matters, and says so when a paste was cut at the limit. */
function SizeNote({ text }: { text: string }) {
  if (text.length < 1024 * 1024) return null;
  const mb = (text.length / 1048576).toFixed(1);
  return (
    <span className={`size-note${text.length >= MAX_CASE_CHARS ? ' full' : ''}`} role="status">
      {text.length >= MAX_CASE_CHARS ? `${mb} MB, the most a case can hold; the rest of the paste was left out` : `${mb} MB`}
    </span>
  );
}

export const CaseCard = forwardRef<HTMLElement, Props>(function CaseCard(
  { index, test, state, canRemove, onChange, onRemove, onRun, onUseOutput },
  ref,
) {
  const result = state?.status === 'done' ? state.result : null;
  const verdictTone = result ? tone(result.verdict) : state ? state.status : 'idle';
  const failed = result && !['AC', 'RAN', 'SKIP'].includes(result.verdict);

  return (
    <section ref={ref} className={`case tone-${verdictTone}`} aria-label={`Case ${index + 1}`}>
      <header className="case-head">
        <h3>Case {index + 1}</h3>
        {state?.status === 'queued' && <span className="badge pending">Queued</span>}
        {state?.status === 'running' && <span className="badge pending running">Running</span>}
        {result && (
          <span className={`badge tone-${tone(result.verdict)}`}>{VERDICTS[result.verdict].label}</span>
        )}
        {result?.time_ms !== undefined && (
          <span className="metrics">
            <span title="Wall-clock run time in your browser">{formatTime(result.time_ms)}</span>
            <span title="Peak program memory, not counting the reserved stack">{formatMemory(result.memory_kb)}</span>
          </span>
        )}
        <span className="case-actions">
          <button type="button" className="ghost" onClick={onRun} title="Run only this case">
            Run
          </button>
          {canRemove && (
            <button type="button" className="ghost" onClick={onRemove} title="Remove this case">
              Remove
            </button>
          )}
        </span>
      </header>

      <div className="io">
        <label>
          <span>Input</span>
          <textarea
            spellCheck={false}
            rows={rowsFor(test.input)}
            value={test.input}
            maxLength={MAX_CASE_CHARS}
            onChange={(e) => onChange({ input: e.target.value })}
          />
          <SizeNote text={test.input} />
        </label>
        <label>
          <span>Expected output</span>
          <textarea
            spellCheck={false}
            rows={rowsFor(test.expected)}
            value={test.expected ?? ''}
            placeholder="Leave empty to run without checking"
            maxLength={MAX_CASE_CHARS}
            onChange={(e) => onChange({ expected: e.target.value })}
          />
          <SizeNote text={test.expected ?? ''} />
        </label>
      </div>

      {result && (
        <div className="result">
          {result.reason && result.verdict !== 'AC' && <p className="reason">{result.reason}</p>}
          {result.checker && result.verdict === 'WA' && <p className="reason">{result.checker}</p>}
          {result.diff && <DiffView diff={result.diff} />}
          {result.stdout !== undefined && (
            <details open={result.verdict === 'RAN' || (!!failed && !result.diff)}>
              <summary>
                Your output
                <span className="muted">
                  {' '}
                  {result.stdout_bytes} bytes{result.stdout_truncated ? ', first 64 KB shown' : ''}
                </span>
              </summary>
              <pre className="output">{result.stdout || <em className="none">nothing printed</em>}</pre>
              {result.verdict === 'RAN' && (
                <button
                  type="button"
                  className="ghost"
                  onClick={onUseOutput}
                  disabled={result.stdout_truncated}
                  title={result.stdout_truncated ? 'Only the first 64 KB of this output was kept, so it can’t be copied whole' : undefined}
                >
                  Use as expected output
                </button>
              )}
            </details>
          )}
          {result.stderr && (
            <details open={result.verdict === 'RE'}>
              <summary>
                Standard error
                {result.stderr_truncated && <span className="muted"> last 16 KB</span>}
              </summary>
              <pre className="output stderr">{result.stderr}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
});
