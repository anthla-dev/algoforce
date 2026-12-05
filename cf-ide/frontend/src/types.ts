export type Verdict = 'AC' | 'WA' | 'TLE' | 'MLE' | 'OLE' | 'RE' | 'CE' | 'RAN' | 'IE' | 'SKIP';
export type Checker = 'tokens' | 'tokens_ci' | 'float' | 'lines' | 'exact';

export interface Language {
  id: string;
  name: string;
  monaco: string;
  version: string;
  compile: string | null;
  run: string;
  debug: boolean;
  notes: string;
  template: string;
}

export interface TestCase {
  id: string;
  input: string;
  expected: string | null;
}

export interface Problem {
  id: number;
  name: string;
  url: string | null;
  grp: string | null;
  time_limit_ms: number;
  memory_limit_mb: number;
  checker: Checker;
  eps: number;
  language: string | null;
  source: string;
  interactive: boolean;
  tests: TestCase[];
}

export interface ProblemSummary {
  id: number;
  name: string;
  url: string | null;
  grp: string | null;
  updated_at: number;
  tests: number;
}

export interface Diagnostic {
  line: number;
  column: number;
  severity: 'error' | 'warning';
  message: string;
}

export interface DiffRow {
  exp_no: number | null;
  exp: string | null;
  act_no: number | null;
  act: string | null;
  differs: boolean;
  anchor: boolean;
}

export interface CaseResult {
  id: string;
  verdict: Verdict;
  reason: string;
  checker?: string | null;
  time_ms?: number;
  wall_ms?: number;
  memory_kb?: number;
  exit_code?: number | null;
  signal?: string | null;
  stdout?: string;
  stdout_bytes?: number;
  stdout_truncated?: boolean;
  stderr?: string;
  stderr_truncated?: boolean;
  diff?: { rows: DiffRow[]; expected_lines: number; actual_lines: number } | null;
  diagnostics?: Diagnostic[];
}

export interface CompileEvent {
  ok: boolean;
  cached: boolean;
  time_ms: number;
  output: string;
  reason: string | null;
  diagnostics: Diagnostic[];
}

export interface DoneEvent {
  verdict: Verdict;
  passed: number;
  total: number;
  max_time_ms: number;
  max_memory_kb: number;
  first_failed: string | null;
}

export type RunEvent =
  | { type: 'compiling'; language: string }
  | ({ type: 'compile' } & CompileEvent)
  | { type: 'case_start'; id: string }
  | { type: 'case'; result: CaseResult }
  | ({ type: 'done' } & DoneEvent)
  | { type: 'error'; message: string };

export type CaseState =
  | { status: 'queued' }
  | { status: 'running' }
  | { status: 'done'; result: CaseResult };

export type RunPhase = 'idle' | 'compiling' | 'running' | 'done';
