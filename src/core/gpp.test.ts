import { describe, expect, it } from 'vitest';
import { planCompile } from './gpp';
import { ASAN_RUNTIME, asanShadowBytes } from './toolchain';

const opts = { memoryMb: 256, std: 'c++23' as const };

describe('planCompile', () => {
  it("maps tourist's command to Clang", () => {
    const plan = planCompile('g++', ['main.cpp', '-o', 'sol.exe', '-O2', '-Wall', '-Wl,--stack=268435456', '-Wfloat-equal', '-Wconversion',
      '-Wlogical-op', '-Wshift-overflow=2', '-Wduplicated-cond', '-Wcast-qual', '-Wcast-align', '-D_GLIBCXX_DEBUG',
      '-fsanitize=address,undefined', '-fno-sanitize-recover', '-fstack-protector'], opts);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.output).toBe('sol.exe');
    expect(plan.ubsan).toBe(true);
    expect(plan.notes).toEqual([]);
    expect(plan.args.slice(0, 5)).toEqual(['clang++', 'main.cpp', '-o', 'main.wasm', '-Wno-unknown-warning-option']);
    for (const f of ['-std=c++23', '-O2', '-Wall', '-Wfloat-equal', '-Wconversion', '-Wlogical-op', '-Wshift-overflow', '-Wduplicated-cond',
      '-D_GLIBCXX_DEBUG', '-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_DEBUG', '-fsanitize=address,undefined', '-fsanitize-trap=all', ASAN_RUNTIME,
      '-fstack-protector', '-fno-exceptions', '-fcolor-diagnostics']) expect(plan.args).toContain(f);
    for (const f of ['-Wl,--stack=268435456', '-Wshift-overflow=2', '-fno-sanitize-recover', '-DONLINE_JUDGE']) expect(plan.args).not.toContain(f);
  });

  it('builds with AddressSanitizer: its runtime, a shadow below the program, and the whole memory limit on top', () => {
    const plan = planCompile('g++', ['main.cpp', '-fsanitize=address', '-o', 'main'], opts);
    if ('error' in plan) throw new Error(plan.error);
    const shadow = asanShadowBytes(256);
    expect(shadow % 65536).toBe(0);
    expect(shadow * 8).toBeGreaterThanOrEqual(shadow + 320 * 2 ** 20);
    expect(plan.ubsan).toBe(false);
    expect(plan.notes).toEqual([]);
    for (const f of [ASAN_RUNTIME, '-fsanitize=address', '-fsanitize-address-use-after-return=never', '-Wl,--no-stack-first', `-Wl,--global-base=${shadow}`,
      `-Wl,--max-memory=${shadow + 320 * 2 ** 20}`, `-Wl,-z,stack-size=${64 * 2 ** 20}`, '-Wl,--export=__stack_low', '-Wl,--export=__global_base',
      '-Wl,--wrap=malloc', '-Wl,--wrap=free', '-Wl,--wrap=posix_memalign']) expect(plan.args).toContain(f);
    expect(plan.args).not.toContain('-fsanitize-trap=all');
    expect(plan.args).not.toContain(`-Wl,--max-memory=${320 * 2 ** 20}`);
  });

  it('skips the sanitizers the browser can’t run, with a note', () => {
    const plan = planCompile('g++', ['main.cpp', '-fsanitize=address,leak', '-fsanitize=thread'], opts);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.notes).toEqual(["-fsanitize=leak isn't available in the browser, so it was skipped", "-fsanitize=thread isn't available in the browser, so it was skipped"]);
    expect(plan.args).toContain('-fsanitize=address');
    expect(plan.args).not.toContain('-fsanitize=thread');
    const plain = planCompile('g++', ['main.cpp'], opts);
    if ('error' in plain) throw new Error(plain.error);
    expect(plain.args).not.toContain(ASAN_RUNTIME);
    expect(plain.args).toContain(`-Wl,--max-memory=${320 * 2 ** 20}`);
  });

  it('keeps the standard the user asks for and defaults to the problem’s', () => {
    const own = planCompile('g++', ['-std=c++17', 'main.cpp'], opts);
    const dflt = planCompile('g++', ['main.cpp'], opts);
    if ('error' in own || 'error' in dflt) throw new Error('unexpected error');
    expect(own.args.filter((a) => a.startsWith('-std='))).toEqual(['-std=c++17']);
    expect(dflt.args.filter((a) => a.startsWith('-std='))).toEqual(['-std=c++23']);
    expect(dflt.output).toBe('a.out');
    expect(dflt.args).not.toContain('-O2');
  });

  it('handles options with a separate value', () => {
    const plan = planCompile('g++', ['-D', 'LOCAL', '-x', 'c++', 'main.cpp', '-oprog'], opts);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.args).toContain('LOCAL');
    expect(plan.args).not.toContain('c++');
    expect(plan.output).toBe('prog');
  });

  it('compiles other .cpp files the problem has, one at a time', () => {
    const files = { ...opts, files: ['brute.cpp', 'in1'] };
    const plan = planCompile('g++', ['brute.cpp', '-o', 'brute'], files);
    if ('error' in plan) throw new Error(plan.error);
    expect(plan.source).toBe('brute.cpp');
    expect(plan.args.slice(0, 2)).toEqual(['clang++', 'brute.cpp']);
    expect(planCompile('g++', ['in1'], files)).toEqual({ error: 'g++: error: in1: not a C++ file (name C++ files .cpp)' });
    expect(planCompile('g++', ['main.cpp', 'brute.cpp'], files)).toEqual({ error: 'g++: error: compile one .cpp file at a time' });
    expect(planCompile('g++', ['main.cpp', '-o', 'brute.cpp'], files)).toEqual({ error: "g++: error: can't write the program to 'brute.cpp'" });
  });

  it('explains mistakes', () => {
    expect(planCompile('g++', ['sol.cpp'], opts)).toEqual({ error: "g++: error: sol.cpp: No such file or directory (the editor's code is main.cpp)" });
    expect(planCompile('g++', ['-O2'], opts)).toEqual({ error: "g++: fatal error: no input files (the editor's code is main.cpp)" });
    expect(planCompile('g++', ['main.cpp', '-o'], opts)).toEqual({ error: "g++: error: missing filename after '-o'" });
    expect(planCompile('g++', ['main.cpp', '-c'], opts)).toEqual({ error: "g++: error: -c isn't supported here; compile straight to a program with -o" });
  });
});
