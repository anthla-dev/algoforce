import { describe, expect, it } from 'vitest';
import { COMPILE_URL, compileRequest, includedFiles, quoteArg, readAnswer, runRequest, signalMessage, type Build } from './explorer';

const build: Build = { name: 'main.cpp', source: 'int main() {}\n', args: ['-O2', '-DX=a b', "-DY='q'"], files: { 'lib.h': 'int x;\n' } };

describe('Compiler Explorer requests', () => {
  it('compile and link GCC on godbolt.org without running, assembly or keeping the code', () => {
    expect(COMPILE_URL).toBe('https://godbolt.org/api/compiler/g162/compile');
    expect(compileRequest(build)).toEqual({
      source: 'int main() {}\n',
      options: {
        userArguments: "-O2 '-DX=a b' '-DY='\\''q'\\'''",
        tools: [],
        libraries: [],
        compilerOptions: { skipAsm: true, executorRequest: false },
        filters: { binary: true, execute: false },
      },
      lang: 'c++',
      allowStoreCodeDebug: false,
      files: [{ filename: 'lib.h', contents: 'int x;\n' }],
    });
  });

  it('run the program with the input as its stdin', () => {
    expect(runRequest(build, '3\n1 2 3\n').options).toMatchObject({
      compilerOptions: { skipAsm: true, executorRequest: true },
      filters: { execute: true },
      executeParameters: { args: [], stdin: '3\n1 2 3\n' },
    });
  });

  it('quote only arguments that need it, the way a shell reads them', () => {
    expect(['-O2', '-std=c++20', '-fsanitize=address,undefined', '-Wl,-z,stack-size=268435456', '-DMAX=1e5+7'].map(quoteArg))
      .toEqual(['-O2', '-std=c++20', '-fsanitize=address,undefined', '-Wl,-z,stack-size=268435456', '-DMAX=1e5+7']);
    expect(['', 'a b', '$HOME', 'it\'s', '-D"x"'].map(quoteArg)).toEqual(["''", "'a b'", "'$HOME'", "'it'\\''s'", '\'-D"x"\'']);
  });

  it('send the editor files the code includes, through other headers too, and nothing else', () => {
    const files = { 'a.h': '#include "b.h"\n#include <vector>\n', 'b.h': '  #  include "./a.h"\n', 'c.h': '', in1: '#include "c.h"' };
    expect(includedFiles('#include "a.h"\n#include "missing.h"\n// #include "c.h"\n', files)).toEqual({ 'a.h': files['a.h'], 'b.h': files['b.h'] });
    expect(includedFiles('int main() {}', files)).toEqual({});
  });
});

describe('Compiler Explorer answers', () => {
  it('give back the compiler’s output with <source> named as the file, colours kept', () => {
    const json = {
      code: 1,
      stdout: [],
      stderr: [{ text: '\x1b[01m\x1b[K<source>:3:5:\x1b[m\x1b[K \x1b[01;31m\x1b[Kerror: \x1b[m\x1b[K' }, { text: '    3 | int a = ;' }],
      timedOut: false,
    };
    expect(readAnswer(json, 'brute.cpp')).toEqual({
      code: 1,
      stdout: '',
      stderr: '\x1b[01m\x1b[Kbrute.cpp:3:5:\x1b[m\x1b[K \x1b[01;31m\x1b[Kerror: \x1b[m\x1b[K\n    3 | int a = ;\n',
      timedOut: false,
      truncated: false,
      ran: false,
      ms: null,
      build: null,
    });
  });

  it('give back what a run printed, leaving the program’s own output as it was', () => {
    const json = {
      code: 139,
      didExecute: true,
      execTime: '15.6',
      stdout: [{ text: 'saw <source>' }, { text: '' }],
      stderr: [{ text: '    #0 0x401136 in main <source>:7' }],
      buildResult: { code: 0, stdout: [], stderr: [{ text: '<source>:2:1: warning: x' }] },
    };
    expect(readAnswer(json, 'main.cpp')).toMatchObject({
      code: 139,
      ran: true,
      ms: 16,
      stdout: 'saw <source>\n\n',
      stderr: '    #0 0x401136 in main main.cpp:7\n',
      build: { code: 0, stderr: 'main.cpp:2:1: warning: x\n' },
    });
  });

  it('leave out the [Truncated] mark Compiler Explorer adds when it cuts output off', () => {
    const json = { code: -1, didExecute: true, truncated: true, stdout: [{ text: '1 2 3' }, { text: '[Truncated]' }], stderr: [] };
    expect(readAnswer(json, 'main.cpp')).toMatchObject({ stdout: '1 2 3\n', truncated: true });
    expect(readAnswer({ ...json, truncated: false }, 'main.cpp')).toMatchObject({ stdout: '1 2 3\n[Truncated]\n' });
  });

  it('refuse anything that isn’t a Compiler Explorer answer', () => {
    for (const bad of [null, 'text', [], {}, { code: '0' }, { code: 0, stdout: 'x' }, { code: 0, stderr: [{ text: 1 }] }, { code: 0, buildResult: {} }]) {
      expect(readAnswer(bad, 'main.cpp')).toBeNull();
    }
    expect(readAnswer({ code: 0 }, 'main.cpp')).toMatchObject({ stdout: '', stderr: '', ms: null });
  });

  it('name the signal behind an exit code above 128, as bash does', () => {
    expect([139, 134, 136, 137, 132, 135].map(signalMessage))
      .toEqual(['Segmentation fault', 'Aborted', 'Floating point exception', 'Killed', 'Illegal instruction', 'Bus error']);
    expect([0, 1, 128, 140, -1].map(signalMessage)).toEqual([null, null, null, null, null]);
  });
});
