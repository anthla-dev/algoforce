import type { CheckResult } from './checkers';
import type { Checker } from './problem';
import type { DiffWindow } from './run';

export type TrapKind = 'OLE' | 'STACK_OVERFLOW' | 'STACK' | 'SIGSEGV' | 'SIGFPE' | 'SIGABRT' | 'ERROR';

export interface Trap {
  kind: TrapKind;
  message: string;
}

export interface ProgramExit {
  exit: number;
  trap: Trap | null;
  wallMs: number;
  memoryBytes: number;
}

export type CompilerRequest =
  | { type: 'init'; modules: [string, WebAssembly.Module][]; resources: ArrayBuffer | null }
  | { type: 'compile'; id: number; source: string; args: string[]; name: string };

export type CompilerMessage =
  | { type: 'module'; url: string; module: WebAssembly.Module }
  | { type: 'resources'; bytes: ArrayBuffer }
  | { type: 'compiling'; id: number }
  | { type: 'compiled'; id: number; ok: boolean; wasm: Uint8Array | null; log: string; ms: number; reason: string | null };

export interface RunJob {
  wasm: Uint8Array;
  input: Uint8Array;
  outputLimit: number;
  expected: string | null;
  checker: Checker;
  eps: number;
}

export type RunnerMessage =
  | { type: 'started' }
  | { type: 'finished' }
  | ({ type: 'result'; stdout: Uint8Array; stderr: Uint8Array; stdoutBytes: number; check: CheckResult | null; diff: DiffWindow | null } & ProgramExit);

export interface TermJob {
  wasm: Uint8Array;
  stdin: Uint8Array | null;
  tty: SharedArrayBuffer | null;
  outputLimit: number;
}

export type TermMessage =
  | { type: 'out'; fd: 1 | 2; data: Uint8Array }
  | { type: 'drained' }
  | ({ type: 'exit' } & ProgramExit);
