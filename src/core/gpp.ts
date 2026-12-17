import { SOURCE, isCpp, isFileName, withoutDotSlash } from './files';

export const COMPILERS = ['g++', 'c++'];

interface CompilePlan {
  source: string;
  args: string[];
  output: string;
}

const TAKES_VALUE = new Set(['-D', '-U', '-I', '-include', '-isystem', '-x']);
const NOT_A_PROGRAM = /^-(c|S|E|M|MM|shared)$/;

export function planCompile(command: string, argv: string[], files: string[] = []): CompilePlan | { error: string } {
  const sources = new Set([SOURCE, ...files.filter(isCpp)]);
  const args: string[] = [];
  let output = 'a.out';
  let source: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || (a.startsWith('-o') && a.length > 2)) {
      const name = a === '-o' ? argv[++i] : a.slice(2);
      if (!name) return { error: `${command}: error: missing filename after '-o'` };
      if (!isFileName(name) || sources.has(name)) return { error: `${command}: error: can't write the program to '${name}'` };
      output = name;
    } else if (TAKES_VALUE.has(a)) {
      if (i + 1 >= argv.length) return { error: `${command}: error: missing argument to '${a}'` };
      args.push(a, argv[++i]);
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
    } else {
      args.push(a);
    }
  }
  if (!source) return { error: `${command}: fatal error: no input files (the editor's code is ${SOURCE})` };
  return { source, args, output };
}
