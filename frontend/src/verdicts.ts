import type { Verdict } from './types';

export const VERDICTS: Record<Verdict, { label: string; short: string }> = {
  AC: { label: 'Accepted', short: 'AC' },
  WA: { label: 'Wrong answer', short: 'WA' },
  TLE: { label: 'Time limit exceeded', short: 'TLE' },
  MLE: { label: 'Memory limit exceeded', short: 'MLE' },
  OLE: { label: 'Output limit exceeded', short: 'OLE' },
  RE: { label: 'Runtime error', short: 'RE' },
  CE: { label: 'Compilation error', short: 'CE' },
  RAN: { label: 'Ran without a check', short: 'Ran' },
  IE: { label: 'Judge error', short: 'IE' },
  SKIP: { label: 'Stopped', short: 'Stop' },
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
