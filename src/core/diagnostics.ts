import { SOURCE } from './files';

export interface Diagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

const MAX_DIAGNOSTICS = 200;
const MAX_MESSAGE_CHARS = 500;
const escaped = SOURCE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LINE = new RegExp(`^(?:.*\\/)?${escaped}:(\\d+):(?:(\\d+):)?\\s*(?:fatal error|error|warning)\\s*:\\s*(.*)$`);

export function parseDiagnostics(log: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const raw of log.split('\n')) {
    const m = LINE.exec(raw.trim());
    if (!m) continue;
    out.push({
      line: +m[1],
      column: +(m[2] ?? 1),
      severity: /warning\s*:/.test(raw) ? 'warning' : 'error',
      message: m[3].trim().slice(0, MAX_MESSAGE_CHARS),
    });
  }
  return out.slice(0, MAX_DIAGNOSTICS);
}

export function countDiagnostics(diagnostics: readonly Diagnostic[]) {
  let errors = 0;
  let warnings = 0;
  for (const d of diagnostics) {
    if (d.severity === 'error') errors++;
    else warnings++;
  }
  return { errors, warnings };
}
