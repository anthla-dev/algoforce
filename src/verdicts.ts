import type { Verdict } from './types';

export const VERDICTS: Record<Verdict, { label: string }> = {
  AC: { label: 'Accepted' },
  WA: { label: 'Wrong answer' },
  TLE: { label: 'Time limit exceeded' },
  MLE: { label: 'Memory limit exceeded' },
  OLE: { label: 'Output limit exceeded' },
  RE: { label: 'Runtime error' },
  CE: { label: 'Compilation error' },
  RAN: { label: 'Ran without a check' },
  IE: { label: 'Judge error' },
  SKIP: { label: 'Stopped' },
};

export const tone = (v: Verdict) => v.toLowerCase();

export function formatMemory(kb: number | undefined): string {
  if (kb === undefined) return '';
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
}

export function formatTime(ms: number | undefined): string {
  return ms === undefined ? '' : `${ms} ms`;
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';
