import { describe, expect, it } from 'vitest';
import { planCompile } from './gpp';

const plan = (line: string, files: string[] = []) => planCompile('g++', line.split(' ').filter(Boolean), files);

describe('planCompile', () => {
  it("keeps tourist's flags as they are and picks out the source and the program's name", () => {
    expect(plan('main.cpp -o sol.exe -O2 -Wall -Wl,--stack=268435456 -Wfloat-equal -Wconversion -fsanitize=address,undefined -D_GLIBCXX_DEBUG -std=c++20'))
      .toEqual({
        source: 'main.cpp',
        output: 'sol.exe',
        args: ['-O2', '-Wall', '-Wl,--stack=268435456', '-Wfloat-equal', '-Wconversion', '-fsanitize=address,undefined', '-D_GLIBCXX_DEBUG', '-std=c++20'],
      });
    expect(plan('-O2 ./main.cpp')).toEqual({ source: 'main.cpp', output: 'a.out', args: ['-O2'] });
    expect(plan('-D LOCAL -x c++ -omain main.cpp')).toEqual({ source: 'main.cpp', output: 'main', args: ['-D', 'LOCAL', '-x', 'c++'] });
  });

  it('compiles other .cpp files from the editor, one at a time', () => {
    expect(plan('brute.cpp -o brute', ['brute.cpp', 'in1'])).toMatchObject({ source: 'brute.cpp', output: 'brute' });
    expect(plan('main.cpp brute.cpp', ['brute.cpp'])).toEqual({ error: 'g++: error: compile one .cpp file at a time' });
    expect(plan('in1', ['in1'])).toEqual({ error: 'g++: error: in1: not a C++ file (name C++ files .cpp)' });
    expect(plan('sol.cpp')).toEqual({ error: "g++: error: sol.cpp: No such file or directory (the editor's code is main.cpp)" });
  });

  it('turns down commands that make no program or would write over a source', () => {
    expect(plan('-O2')).toEqual({ error: "g++: fatal error: no input files (the editor's code is main.cpp)" });
    expect(plan('main.cpp -c')).toEqual({ error: "g++: error: -c isn't supported here; compile straight to a program with -o" });
    expect(plan('main.cpp -o')).toEqual({ error: "g++: error: missing filename after '-o'" });
    expect(plan('main.cpp -o main.cpp')).toEqual({ error: "g++: error: can't write the program to 'main.cpp'" });
    expect(plan('main.cpp -o ../x')).toEqual({ error: "g++: error: can't write the program to '../x'" });
    expect(plan('main.cpp -D')).toEqual({ error: "g++: error: missing argument to '-D'" });
  });
});
