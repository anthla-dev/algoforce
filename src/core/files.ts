import { LIMITS } from './limits';

export type Files = Record<string, string>;

export const SOURCE = 'main.cpp';

export const isFileName = (name: string) => /^[\w.+-]{1,64}$/.test(name) && name !== '.' && name !== '..' && name !== '__proto__';

export const isCpp = (name: string) => /\.(cpp|cc|cxx|c\+\+)$/i.test(name);

export const hasFile = (files: Files, name: string) => Object.hasOwn(files, name);

export const fileText = (files: Files, name: string): string | undefined =>
  Object.hasOwn(files, name) && typeof files[name] === 'string' ? files[name] : undefined;

export const withoutDotSlash = (name: string) => name.replace(/^\.\//, '');

export function fileRoom(files: Files, name: string): number {
  let others = 0;
  for (const [n, text] of Object.entries(files)) if (n !== name) others += text.length;
  return Math.max(0, Math.min(LIMITS.fileChars, LIMITS.totalFileChars - others));
}

export function nextInputName(files: Files): string {
  for (let k = 1; ; k++) if (!hasFile(files, `in${k}`)) return `in${k}`;
}

export function nameProblem(name: string, files: Files, current?: string): string | null {
  if (!name) return 'Type a name';
  if (name === current) return null;
  if (name === SOURCE) return `${SOURCE} is the solution`;
  if (!isFileName(name)) return 'Use letters, digits, dots, dashes and underscores';
  if (hasFile(files, name)) return `${name} already exists`;
  if (current === undefined && Object.keys(files).length >= LIMITS.maxFiles) return `A problem can have at most ${LIMITS.maxFiles} files`;
  return null;
}

export function downloadName(problemName: string): string {
  const base = problemName.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, LIMITS.downloadNameChars);
  return `${base || 'Untitled-problem'}.cpp`;
}
