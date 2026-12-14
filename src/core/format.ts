import { KB, MB } from './limits';

const trimmed = (n: number) => String(Number(n.toFixed(1)));

export function formatBytes(bytes: number): string {
  if (bytes >= MB) return `${trimmed(bytes / MB)} MB`;
  if (bytes >= KB) return `${trimmed(bytes / KB)} KB`;
  return `${bytes} bytes`;
}

export function formatMemory(kb: number | undefined): string {
  if (kb === undefined) return '';
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
}

export const formatTime = (ms: number | undefined) => (ms === undefined ? '' : `${ms} ms`);

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
