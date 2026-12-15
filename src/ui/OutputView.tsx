import { countDiagnostics } from '../core/diagnostics';
import { plural } from '../core/format';
import type { CompileResult } from '../core/run';

interface Props {
  compile: CompileResult | null;
  canRun: boolean;
  onJump: (line: number) => void;
}

export function OutputView({ compile, canRun, onJump }: Props) {
  const { errors, warnings } = countDiagnostics(compile?.diagnostics ?? []);
  if (!compile) {
    return (
      <p className="view-empty">
        {canRun ? 'Press Run, and compiler warnings and errors show up here.' : 'Run is off because Test cases is turned off in Settings. Turn it on, press Run, and compiler warnings and errors show up here.'}
      </p>
    );
  }
  return (
    <>
      <p className={`output-summary${compile.ok ? '' : ' failed'}`}>
        {compile.ok ? (compile.cached ? 'Cached build' : `Built in ${compile.timeMs} ms`) : `Compilation failed${compile.reason ? `: ${compile.reason}` : ''}`}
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
