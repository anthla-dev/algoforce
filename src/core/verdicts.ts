export type Verdict = 'AC' | 'WA' | 'TLE' | 'MLE' | 'OLE' | 'RE' | 'CE' | 'RAN' | 'IE' | 'SKIP';

export const VERDICT_LABELS: Record<Verdict, string> = {
  AC: 'Accepted',
  WA: 'Wrong answer',
  TLE: 'Time limit exceeded',
  MLE: 'Memory limit exceeded',
  OLE: 'Output limit exceeded',
  RE: 'Runtime error',
  CE: 'Compilation error',
  RAN: 'Ran without a check',
  IE: 'Judge error',
  SKIP: 'Stopped',
};

export const verdictTone = (v: Verdict) => v.toLowerCase();

export const isFailure = (v: Verdict) => v !== 'AC' && v !== 'RAN' && v !== 'SKIP';

export function overallVerdict(verdicts: Verdict[]): Verdict {
  const failed = verdicts.find(isFailure);
  if (failed) return failed;
  if (verdicts.includes('SKIP')) return 'SKIP';
  return verdicts.includes('RAN') ? 'RAN' : 'AC';
}
