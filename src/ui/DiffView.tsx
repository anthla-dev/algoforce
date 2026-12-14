import type { CaseResult } from '../core/types';

type Diff = NonNullable<CaseResult['diff']>;

export function DiffView({ diff }: { diff: Diff }) {
  const rows = diff.rows;
  if (!rows.length) return null;
  return (
    <div className="diff" role="table" aria-label="Expected output beside your output">
      <div className="diff-head" role="row">
        <span role="columnheader">Expected</span>
        <span role="columnheader">Your output</span>
      </div>
      {rows.map((r, i) => (
        <div
          key={i}
          role="row"
          className={`diff-row${r.differs ? ' differs' : ''}${r.anchor ? ' anchor' : ''}`}
        >
          <span className="ln">{r.exp_no ?? ''}</span>
          <code className="cell">{r.exp ?? <em className="none">no line</em>}</code>
          <span className="ln">{r.act_no ?? ''}</span>
          <code className="cell">{r.act ?? <em className="none">no line</em>}</code>
        </div>
      ))}
      <div className="diff-foot">
        Around the first mismatch. Expected has {diff.expected_lines} lines, yours has {diff.actual_lines}.
      </div>
    </div>
  );
}
