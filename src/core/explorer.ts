import { fileText, withoutDotSlash, type Files } from './files';

const EXPLORER = 'https://godbolt.org';

export const EXPLORER_HOST = 'godbolt.org';

export const GCC = { id: 'g162', version: '16.2' };

export const COMPILE_URL = `${EXPLORER}/api/compiler/${GCC.id}/compile`;

export interface Build {
  name: string;
  source: string;
  args: string[];
  files: Files;
}

export interface Answer {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  ran: boolean;
  ms: number | null;
  build: Answer | null;
}

interface Line {
  text: string;
}

const INCLUDE = /^[ \t]*#[ \t]*include[ \t]*"([^"\n]+)"/gm;

const PLAIN_ARG = /^[\w@%+=:,./-]+$/;

export function includedFiles(source: string, files: Files): Files {
  const found: Files = {};
  const queue = [source];
  while (queue.length) {
    for (const m of queue.pop()!.matchAll(INCLUDE)) {
      const name = withoutDotSlash(m[1]);
      const text = fileText(files, name);
      if (text === undefined || Object.hasOwn(found, name)) continue;
      found[name] = text;
      queue.push(text);
    }
  }
  return found;
}

export const quoteArg = (arg: string) => (PLAIN_ARG.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);

const request = (build: Build, options: object) => ({
  source: build.source,
  options: { userArguments: build.args.map(quoteArg).join(' '), tools: [], libraries: [], ...options },
  lang: 'c++',
  allowStoreCodeDebug: false,
  files: Object.entries(build.files).map(([filename, contents]) => ({ filename, contents })),
});

export const compileRequest = (build: Build) => request(build, {
  compilerOptions: { skipAsm: true, executorRequest: false },
  filters: { binary: true, execute: false },
});

export const runRequest = (build: Build, stdin: string) => request(build, {
  compilerOptions: { skipAsm: true, executorRequest: true },
  filters: { execute: true },
  executeParameters: { args: [], stdin },
});

const isLines = (value: unknown): value is Line[] =>
  Array.isArray(value) && value.every((l) => typeof l === 'object' && l !== null && typeof (l as Line).text === 'string');

const TRUNCATED = '[Truncated]';

const joinLines = (lines: Line[], name: string | null) =>
  lines.map((l) => `${name === null ? l.text : l.text.replaceAll('<source>', name)}\n`).join('');

const untruncated = (lines: Line[], truncated: boolean) => (truncated && lines.at(-1)?.text === TRUNCATED ? lines.slice(0, -1) : lines);

export function readAnswer(json: unknown, name: string): Answer | null {
  if (typeof json !== 'object' || json === null) return null;
  const r = json as Record<string, unknown>;
  const stdout = r.stdout ?? [];
  const stderr = r.stderr ?? [];
  if (typeof r.code !== 'number' || !isLines(stdout) || !isLines(stderr)) return null;
  const build = r.buildResult === undefined ? null : readAnswer(r.buildResult, name);
  if (r.buildResult !== undefined && !build) return null;
  const ran = r.didExecute === true;
  const truncated = r.truncated === true;
  const ms = Number(r.execTime);
  return {
    code: r.code,
    stdout: joinLines(untruncated(stdout, truncated), ran ? null : name),
    stderr: joinLines(untruncated(stderr, truncated), name),
    timedOut: r.timedOut === true,
    truncated,
    ran,
    ms: r.execTime !== undefined && r.execTime !== null && Number.isFinite(ms) ? Math.round(ms) : null,
    build,
  };
}

const SIGNALS: Record<number, string> = {
  4: 'Illegal instruction',
  6: 'Aborted',
  7: 'Bus error',
  8: 'Floating point exception',
  9: 'Killed',
  11: 'Segmentation fault',
};

export const signalMessage = (code: number): string | null => (code > 128 ? SIGNALS[code - 128] ?? null : null);
