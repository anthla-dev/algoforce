import { describe, expect, it } from 'vitest';
import { planCompile } from './gpp';
import { clangArgs } from './toolchain';
import { isPchError, pchStandard, startsWithBitsInclude, withPch } from './pch';

const STANDARDS = new Set(['c++20', 'c++23']);
const NAMES = new Set(['NDEBUG', 'N', 'EOF']);
const SOLUTION = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {}\n';
const terminal = (line: string) => {
  const plan = planCompile('g++', line.split(' '), { memoryMb: 256, std: 'c++20' });
  if ('error' in plan) throw new Error(plan.error);
  return plan.args;
};
const decide = (args: string[], source = SOLUTION) => pchStandard(source, args, STANDARDS, NAMES);

describe('startsWithBitsInclude', () => {
  it('accepts the include after blank lines, comments and a byte order mark', () => {
    expect(startsWithBitsInclude(SOLUTION)).toBe(true);
    expect(startsWithBitsInclude('﻿\n\n  // A. Watermelon\n/* author */\n#  include<bits/stdc++.h>\n')).toBe(true);
    expect(startsWithBitsInclude('#include <bits/stdc++.h> // everything\n')).toBe(true);
  });

  it('refuses anything that could change what the header means', () => {
    expect(startsWithBitsInclude('#define _GLIBCXX_DEBUG\n#include <bits/stdc++.h>\n')).toBe(false);
    expect(startsWithBitsInclude('#pragma GCC optimize("O3")\n#include <bits/stdc++.h>\n')).toBe(false);
    expect(startsWithBitsInclude('#include <iostream>\n#include <bits/stdc++.h>\n')).toBe(false);
    expect(startsWithBitsInclude('#include "bits/stdc++.h"\n')).toBe(false);
    expect(startsWithBitsInclude('int x;\n')).toBe(false);
    expect(startsWithBitsInclude('')).toBe(false);
  });

  it('knows that a backslash at the end of a line comment hides the next line', () => {
    expect(startsWithBitsInclude('// note \\\n#include <bits/stdc++.h>\n')).toBe(false);
    expect(startsWithBitsInclude('// note \\  \r\n#include <bits/stdc++.h>\n')).toBe(false);
    expect(startsWithBitsInclude('/* a \\\n b */\n#include <bits/stdc++.h>\n')).toBe(true);
  });

  it('refuses an unfinished block comment', () => {
    expect(startsWithBitsInclude('/* #include <bits/stdc++.h>\n')).toBe(false);
  });

  it('stays fast on hostile input', () => {
    const started = performance.now();
    startsWithBitsInclude(`${'/* x */ '.repeat(200_000)}int`);
    startsWithBitsInclude(`${'//'.repeat(500_000)}\n`);
    startsWithBitsInclude(`/*${'*'.repeat(1_000_000)}`);
    startsWithBitsInclude(' '.repeat(2_000_000));
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe('pchStandard', () => {
  it('compiles without the header for AddressSanitizer, which the header wasn’t built for', () => {
    expect(decide(terminal('main.cpp -O2 -fsanitize=address'))).toBeNull();
    expect(decide(terminal('main.cpp -O2 -fsanitize=undefined,address'))).toBeNull();
    expect(decide(terminal('main.cpp -O2 -fsanitize=undefined'))).toBe('c++20');
  });

  it('uses the precompiled header for the Run button in both standards', () => {
    expect(decide(clangArgs(256, 'c++20'))).toBe('c++20');
    expect(decide(clangArgs(256, 'c++23'))).toBe('c++23');
  });

  it('uses it for terminal builds with -O2 and harmless macros', () => {
    expect(decide(terminal('main.cpp -o main -O2 -Wall -Wextra -Wconversion -DLOCAL'))).toBe('c++20');
    expect(decide(terminal('-O2 -D LOCAL -DMAXN=200005 -UONLINE_JUDGE main.cpp'))).toBe('c++20');
    expect(decide(terminal('-O2 -std=c++23 -fsanitize=undefined -g main.cpp'))).toBe('c++23');
    expect(decide(terminal('-O0 -O3 -O2 main.cpp'))).toBe('c++20');
  });

  it('compiles without it when the flags would not match the precompiled header', () => {
    expect(decide(terminal('main.cpp -o main'))).toBeNull();
    expect(decide(terminal('-O3 main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -O0 main.cpp'))).toBeNull();
    expect(decide(terminal('-Os main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -std=c++17 main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -std=gnu++20 main.cpp'))).toBeNull();
  });

  it('compiles without it when a macro could change the library headers', () => {
    expect(decide(terminal('-O2 -D_GLIBCXX_DEBUG main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -D_GLIBCXX_ASSERTIONS main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -DNDEBUG main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -D N=5 main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -Dint=long main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -UEOF main.cpp'))).toBeNull();
    expect(decide(['clang++', 'main.cpp', '-O2', '-std=c++20', '-D'])).toBeNull();
  });

  it('compiles without it when other headers or search paths come into play', () => {
    expect(decide(terminal('-O2 -include main.cpp main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -isystem x main.cpp'))).toBeNull();
    expect(decide(terminal('-O2 -nostdinc++ main.cpp'))).toBeNull();
  });

  it('needs the source to start with the include', () => {
    expect(decide(clangArgs(256, 'c++20'), '#include <iostream>\nint main() {}\n')).toBeNull();
  });

  it('only offers standards that were precompiled', () => {
    expect(pchStandard(SOLUTION, clangArgs(256, 'c++23'), new Set(['c++20']), NAMES)).toBeNull();
    expect(pchStandard(SOLUTION, clangArgs(256, 'c++20'), new Set(), NAMES)).toBeNull();
  });
});

describe('withPch and isPchError', () => {
  it('puts the precompiled header right after the source file', () => {
    expect(withPch(['clang++', 'main.cpp', '-o', 'main.wasm'])).toEqual(['clang++', 'main.cpp', '-include-pch', 'bits/stdc++.h.pch', '-o', 'main.wasm']);
  });

  it('recognises Clang refusing a precompiled header but not ordinary errors', () => {
    expect(isPchError("error: OptimizationLevel differs in precompiled file 'bits/stdc++.h.pch' vs. current file")).toBe(true);
    expect(isPchError("fatal error: malformed or corrupted AST file: 'bits/stdc++.h.pch'")).toBe(true);
    expect(isPchError("main.cpp:3:1: error: unknown type name 'vectr'")).toBe(false);
  });
});
