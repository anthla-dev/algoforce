import { describe, expect, it } from 'vitest';
import { parse } from './command';
import { isFileName } from './files';

const argvs = (line: string) => {
  const r = parse(line);
  if ('error' in r) throw new Error(r.error);
  return r.map((s) => [s.command.argv, s.command.stdin, s.command.stdout, s.then]);
};

describe('parse', () => {
  it('splits words, redirections and && chains', () => {
    expect(argvs('g++ main.cpp -o sol -O2 && ./sol <in1 > out1')).toEqual([
      [['g++', 'main.cpp', '-o', 'sol', '-O2'], null, null, '&&'],
      [['./sol'], 'in1', { file: 'out1', append: false }, null],
    ]);
  });

  it('handles quotes, Windows paths and >>', () => {
    expect(argvs('cd "D:\\stream\\r3\\a" ; echo \'a  b\' "c d" >> log')).toEqual([
      [['cd', 'D:\\stream\\r3\\a'], null, null, ';'],
      [['echo', 'a  b', 'c d'], null, { file: 'log', append: true }, null],
    ]);
  });

  it('reports mistakes', () => {
    expect(parse('./a | sort')).toEqual({ error: 'pipes aren’t supported here; use < and > with files' });
    expect(parse('./a <')).toEqual({ error: 'syntax error near <' });
    expect(parse('ls &&')).toEqual({ error: 'syntax error: nothing after &&' });
    expect(parse('&& ls')).toEqual({ error: 'syntax error near &&' });
    expect(parse('echo "hi')).toEqual({ error: 'unmatched quote' });
    expect(parse('   ')).toEqual([]);
  });

  it('accepts only simple file names', () => {
    expect(isFileName('in1')).toBe(true);
    expect(isFileName('sol.exe')).toBe(true);
    expect(isFileName('a/b')).toBe(false);
    expect(isFileName('..')).toBe(false);
  });
});
