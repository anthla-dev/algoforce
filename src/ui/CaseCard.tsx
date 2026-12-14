import { forwardRef } from 'react';
import { formatBytes, formatMemory, formatTime } from '../core/format';
import { LIMITS } from '../core/limits';
import type { TestCase } from '../core/problem';
import type { CaseState } from '../core/run';
import { VERDICT_LABELS, isFailure, verdictTone } from '../core/verdicts';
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

function SizeNote({ text }: { text: string }) {
  if (text.length < 1024 * 1024) return null;
  const mb = (text.length / 1048576).toFixed(1);
  return (
    <span className={`size-note${text.length >= LIMITS.caseChars ? ' full' : ''}`} role="status">
      {text.length >= LIMITS.caseChars ? `${mb} MB, the most a case can hold; the rest of the paste was left out` : `${mb} MB`}
    </span>
  );
}

export const CaseCard = forwardRef<HTMLElement, Props>(function CaseCard(
  { index, test, state, canRemove, onChange, onRemove, onRun, onUseOutput },
  ref,
) {
  const result = state?.status === 'done' ? state.result : null;
  const tone = result ? verdictTone(result.verdict) : state ? state.status : 'idle';
  const failed = result && isFailure(result.verdict);

  return (
    <section ref={ref} className={`case tone-${tone}`} aria-label={`Case ${index + 1}`}>
      <header className="case-head">
        <h3>Case {index + 1}</h3>
        {state?.status === 'queued' && <span className="badge pending">Queued</span>}
        {state?.status === 'running' && <span className="badge pending running">Running</span>}
        {result && (
          <span className={`badge tone-${verdictTone(result.verdict)}`}>{VERDICT_LABELS[result.verdict]}</span>
        )}
        {result?.timeMs !== undefined && (
          <span className="metrics">
            <span title="Wall-clock run time in your browser">{formatTime(result.timeMs)}</span>
            <span title="Peak program memory, not counting the reserved stack">{formatMemory(result.memoryKb)}</span>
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
            maxLength={LIMITS.caseChars}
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
            maxLength={LIMITS.caseChars}
            onChange={(e) => onChange({ expected: e.target.value })}
          />
          <SizeNote text={test.expected ?? ''} />
        </label>
      </div>

      {result && (
        <div className="result">
          {result.reason && result.verdict !== 'AC' && <p className="reason">{result.reason}</p>}
          {result.checkMessage && result.verdict === 'WA' && <p className="reason">{result.checkMessage}</p>}
          {result.diff && <DiffView diff={result.diff} />}
          {result.stdout !== undefined && (
            <details open={result.verdict === 'RAN' || (!!failed && !result.diff)}>
              <summary>
                Your output
                <span className="muted">
                  {' '}
                  {result.stdoutBytes} bytes{result.stdoutTruncated ? `, first ${formatBytes(LIMITS.shownStdoutChars)} shown` : ''}
                </span>
              </summary>
              <pre className="output">{result.stdout || <em className="none">nothing printed</em>}</pre>
              {result.verdict === 'RAN' && (
                <button
                  type="button"
                  className="ghost"
                  onClick={onUseOutput}
                  disabled={result.stdoutTruncated}
                  title={result.stdoutTruncated ? `Only the first ${formatBytes(LIMITS.shownStdoutChars)} of this output was kept, so it can’t be copied whole` : undefined}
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
                {result.stderrTruncated && <span className="muted"> last {formatBytes(LIMITS.shownStderrChars)}</span>}
              </summary>
              <pre className="output stderr">{result.stderr}</pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
});
