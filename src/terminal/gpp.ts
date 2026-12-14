import { maxMemoryBytes, stackMb } from '../judge/limits';
import type { Standard } from '../types';
import { isFileName } from './parse';

export const SOURCE = 'main.cpp';
export const COMPILERS = ['g++', 'c++', 'gcc', 'clang++'];

export interface CompilePlan {
  args: string[];
  output: string;
  notes: string[];
  ubsan: boolean;
}

const UNSUPPORTED_SANITIZERS = new Set(['address', 'leak', 'thread', 'memory', 'hwaddress', 'kernel-address']);
const DROP = /^(-static|-pipe|-s|-l.*|-fexceptions|-fno-sanitize-recover.*|-fsanitize-recover.*|-Wl,.*|-march=.*|-mtune=.*)$/;
const TAKES_VALUE = new Set(['-D', '-U', '-I', '-include', '-isystem']);
const NOT_A_PROGRAM = /^-(c|S|E|M|MM|MD|MMD|shared)$/;

export function planCompile(command: string, argv: string[], opts: { memoryMb: number; std: Standard }): CompilePlan | { error: string } {
  const flags: string[] = [];
  const notes: string[] = [];
  let output = 'a.out';
  let hasSource = false;
  let hasStd = false;
  let ubsan = false;
  let debug = false;
  let assertions = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || (a.startsWith('-o') && a.length > 2)) {
      const name = a === '-o' ? argv[++i] : a.slice(2);
      if (!name) return { error: `${command}: error: missing filename after '-o'` };
      if (!isFileName(name) || name === SOURCE) return { error: `${command}: error: can't write the program to '${name}'` };
      output = name;
    } else if (a === '-x') {
      i++;
    } else if (TAKES_VALUE.has(a)) {
      if (i + 1 >= argv.length) return { error: `${command}: error: missing argument to '${a}'` };
      flags.push(a, argv[++i]);
      if (a === '-D' && /^_GLIBCXX_DEBUG(_PEDANTIC)?$/.test(argv[i])) debug = true;
      if (a === '-D' && argv[i] === '_GLIBCXX_ASSERTIONS') assertions = true;
    } else if (!a.startsWith('-')) {
      if (a === SOURCE || a === `./${SOURCE}`) hasSource = true;
      else return { error: `${command}: error: ${a}: No such file or directory (the editor's code is ${SOURCE})` };
    } else if (NOT_A_PROGRAM.test(a)) {
      return { error: `${command}: error: ${a} isn't supported here; compile straight to a program with -o` };
    } else if (a.startsWith('-std=')) {
      hasStd = true;
      flags.push(a);
    } else if (/^-Wshift-overflow=\d$/.test(a)) {
      flags.push('-Wshift-overflow');
    } else if (a.startsWith('-fsanitize=')) {
      const kinds = a.slice('-fsanitize='.length).split(',').filter(Boolean);
      const dropped = kinds.filter((k) => UNSUPPORTED_SANITIZERS.has(k));
      const kept = kinds.filter((k) => !UNSUPPORTED_SANITIZERS.has(k));
      if (dropped.length) notes.push(`-fsanitize=${dropped.join(',')} isn't available in the browser, so it was skipped`);
      if (kept.length) {
        flags.push(`-fsanitize=${kept.join(',')}`);
        ubsan = true;
      }
    } else if (DROP.test(a)) {
      continue;
    } else {
      if (a === '-D_GLIBCXX_DEBUG' || a === '-D_GLIBCXX_DEBUG_PEDANTIC') debug = true;
      if (a === '-D_GLIBCXX_ASSERTIONS') assertions = true;
      flags.push(a);
    }
  }
  if (!hasSource) return { error: `${command}: fatal error: no input files (the editor's code is ${SOURCE})` };

  const extra: string[] = [];
  if (!hasStd) extra.push(`-std=${opts.std}`);
  if (debug) extra.push('-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG');
  else if (assertions) extra.push('-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_EXTENSIVE');
  if (ubsan) extra.push('-fsanitize-trap=all');

  return {
    args: [
      'clang++', SOURCE, '-o', 'main.wasm', '-Wno-unknown-warning-option', ...extra, ...flags,
      '-fno-exceptions', '-I.', '-lc-printscan-long-double', '-fcolor-diagnostics', '-fansi-escape-codes',
      `-Wl,-z,stack-size=${stackMb(opts.memoryMb) * 1048576}`, `-Wl,--max-memory=${maxMemoryBytes(opts.memoryMb)}`,
    ],
    output,
    notes,
    ubsan,
  };
}
