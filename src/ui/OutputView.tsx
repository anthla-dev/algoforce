import type { CompileEvent } from '../core/types';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const problemCounts = (compile: CompileEvent | null) => ({
  errors: compile?.diagnostics.filter((d) => d.severity === 'error').length ?? 0,
  warnings: compile?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0,
});

export function OutputView({ compile, onJump }: { compile: CompileEvent | null; onJump: (line: number) => void }) {
  const { errors, warnings } = problemCounts(compile);
  if (!compile) return <p className="view-empty">Press Run, and compiler warnings and errors show up here.</p>;
  return (
    <>
      <p className={`output-summary${compile.ok ? '' : ' failed'}`}>
        {compile.ok ? (compile.cached ? 'Cached build' : `Built in ${compile.time_ms} ms`) : `Compilation failed${compile.reason ? `: ${compile.reason}` : ''}`}
        {errors > 0 && ` · ${plural(errors, 'error')}`}
        {warnings > 0 && ` · ${plural(warnings, 'warning')}`}
        {compile.ok && !compile.output && ' · no warnings'}
      </p>
      {compile.diagnostics.length > 0 && (
        <ul className="diags">
          {compile.diagnostics.map((d, i) => (
            <li key={i} className={d.severity}>
              <button type="button" onClick={() => onJump(d.line)}>Line {d.line}</button>
              <span>{d.message}</span>
            </li>
          ))}
        </ul>
      )}
      {compile.output && <pre>{compile.output}</pre>}
    </>
  );
}
