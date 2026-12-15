import { SOURCE, isCpp, isFileName, withoutDotSlash } from './files';
import { GCC_EXTENSION_FLAGS, LIBRARY_FLAGS, PROGRAM, asanFlags, memoryFlags } from './toolchain';
import type { Standard } from './problem';

export const COMPILERS = ['g++', 'c++', 'gcc', 'clang++'];

interface CompilePlan {
  source: string;
  args: string[];
  output: string;
  notes: string[];
  ubsan: boolean;
}

const UNSUPPORTED_SANITIZERS = new Set(['leak', 'thread', 'memory', 'hwaddress', 'kernel-address']);
const DROP = /^(-static|-pipe|-s|-l.*|-fexceptions|-fno-sanitize-recover.*|-fsanitize-recover.*|-Wl,.*|-march=.*|-mtune=.*)$/;
const TAKES_VALUE = new Set(['-D', '-U', '-I', '-include', '-isystem']);
const NOT_A_PROGRAM = /^-(c|S|E|M|MM|MD|MMD|shared)$/;
const WANTS_VLA_WARNING = /^-(W?pedantic|pedantic-errors|W(error=)?vla(-cxx-extension)?)$/;

export function planCompile(
  command: string,
  argv: string[],
  opts: { memoryMb: number; std: Standard; files?: string[] },
): CompilePlan | { error: string } {
  const files = opts.files ?? [];
  const sources = new Set([SOURCE, ...files.filter(isCpp)]);
  const flags: string[] = [];
  const notes: string[] = [];
  let output = 'a.out';
  let source: string | null = null;
  let hasStd = false;
  let ubsan = false;
  let asan = false;
  let debug = false;
  let assertions = false;
  let vlaWarning = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || (a.startsWith('-o') && a.length > 2)) {
      const name = a === '-o' ? argv[++i] : a.slice(2);
      if (!name) return { error: `${command}: error: missing filename after '-o'` };
      if (!isFileName(name) || sources.has(name)) return { error: `${command}: error: can't write the program to '${name}'` };
      output = name;
    } else if (a === '-x') {
      i++;
    } else if (TAKES_VALUE.has(a)) {
      if (i + 1 >= argv.length) return { error: `${command}: error: missing argument to '${a}'` };
      flags.push(a, argv[++i]);
      if (a === '-D' && /^_GLIBCXX_DEBUG(_PEDANTIC)?$/.test(argv[i])) debug = true;
      if (a === '-D' && argv[i] === '_GLIBCXX_ASSERTIONS') assertions = true;
    } else if (!a.startsWith('-')) {
      const name = withoutDotSlash(a);
      if (!sources.has(name)) {
        if (files.includes(name)) return { error: `${command}: error: ${a}: not a C++ file (name C++ files .cpp)` };
        return { error: `${command}: error: ${a}: No such file or directory (the editor's code is ${SOURCE})` };
      }
      if (source && source !== name) return { error: `${command}: error: compile one .cpp file at a time` };
      source = name;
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
      if (kept.length) flags.push(`-fsanitize=${kept.join(',')}`);
      if (kept.includes('address')) asan = true;
      if (kept.some((k) => k !== 'address')) ubsan = true;
    } else if (DROP.test(a)) {
      continue;
    } else {
      if (a === '-D_GLIBCXX_DEBUG' || a === '-D_GLIBCXX_DEBUG_PEDANTIC') debug = true;
      if (a === '-D_GLIBCXX_ASSERTIONS') assertions = true;
      if (WANTS_VLA_WARNING.test(a)) vlaWarning = true;
      flags.push(a);
    }
  }
  if (!source) return { error: `${command}: fatal error: no input files (the editor's code is ${SOURCE})` };

  const extra: string[] = [];
  if (!hasStd) extra.push(`-std=${opts.std}`);
  if (debug) extra.push('-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG');
  else if (assertions) extra.push('-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_EXTENSIVE');
  if (ubsan) extra.push('-fsanitize-trap=all');

  return {
    source,
    args: [
      'clang++', source, '-o', PROGRAM, '-Wno-unknown-warning-option', ...extra, ...flags, ...(vlaWarning ? [] : GCC_EXTENSION_FLAGS),
      ...LIBRARY_FLAGS, '-fcolor-diagnostics', '-fansi-escape-codes', ...(asan ? asanFlags(opts.memoryMb) : memoryFlags(opts.memoryMb)),
    ],
    output,
    notes,
    ubsan,
  };
}
