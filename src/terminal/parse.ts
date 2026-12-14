export interface Command {
  argv: string[];
  stdin: string | null;
  stdout: { file: string; append: boolean } | null;
}

export interface Step {
  command: Command;
  then: '&&' | ';' | null;
}

type Token = { op: string } | { word: string };

function tokenize(line: string): Token[] | string {
  const tokens: Token[] = [];
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    const two = line.slice(i, i + 2);
    if (two === '&&' || two === '||' || two === '>>') {
      tokens.push({ op: two });
      i += 2;
      continue;
    }
    if (c === ';' || c === '<' || c === '>' || c === '|' || c === '&') {
      tokens.push({ op: c });
      i++;
      continue;
    }
    let word = '';
    while (i < line.length && !' \t;<>|&'.includes(line[i])) {
      const ch = line[i];
      if (ch === "'") {
        const end = line.indexOf("'", i + 1);
        if (end < 0) return 'unmatched quote';
        word += line.slice(i + 1, end);
        i = end + 1;
      } else if (ch === '"') {
        i++;
        while (i < line.length && line[i] !== '"') {
          if (line[i] === '\\' && (line[i + 1] === '"' || line[i + 1] === '\\')) i++;
          word += line[i++];
        }
        if (i >= line.length) return 'unmatched quote';
        i++;
      } else if (ch === '\\' && i + 1 < line.length) {
        word += line[i + 1];
        i += 2;
      } else {
        word += ch;
        i++;
      }
    }
    tokens.push({ word });
  }
  return tokens;
}

export function parse(line: string): Step[] | { error: string } {
  const tokens = tokenize(line);
  if (typeof tokens === 'string') return { error: tokens };
  const steps: Step[] = [];
  let command: Command = { argv: [], stdin: null, stdout: null };
  const close = (then: Step['then']) => {
    if (!command.argv.length) return command.stdin || command.stdout || then ? 'missing command' : null;
    steps.push({ command, then });
    command = { argv: [], stdin: null, stdout: null };
    return null;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if ('word' in t) {
      command.argv.push(t.word);
      continue;
    }
    if (t.op === '<' || t.op === '>' || t.op === '>>') {
      const target = tokens[i + 1];
      if (!target || !('word' in target)) return { error: `syntax error near ${t.op}` };
      if (t.op === '<') command.stdin = target.word;
      else command.stdout = { file: target.word, append: t.op === '>>' };
      i++;
      continue;
    }
    if (t.op === '&&' || t.op === ';') {
      const err = close(t.op);
      if (err) return { error: `syntax error near ${t.op}` };
      continue;
    }
    if (t.op === '|' || t.op === '||') return { error: 'pipes aren’t supported here; use < and > with files' };
    return { error: `syntax error near ${t.op}` };
  }
  const err = close(null);
  if (err) return { error: err };
  if (steps.length && steps[steps.length - 1].then === '&&') return { error: 'syntax error: nothing after &&' };
  return steps;
}

// __proto__ is refused because assigning it on a plain object changes the object's prototype instead of adding a file.
export const isFileName = (name: string) => /^[\w.+-]{1,64}$/.test(name) && name !== '.' && name !== '..' && name !== '__proto__';

/** Looks a file up by name. Plain `name in files` would also find inherited names such as toString and constructor. */
export const hasFile = (files: Record<string, string>, name: string) => Object.hasOwn(files, name);
export const fileText = (files: Record<string, string>, name: string): string | undefined =>
  Object.hasOwn(files, name) && typeof files[name] === 'string' ? files[name] : undefined;
