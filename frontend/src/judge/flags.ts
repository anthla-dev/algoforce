// Compiler and linker arguments, shared by the compile worker and the Node tests.
import { maxMemoryBytes, stackMb } from './limits';

// -flto=thin matters for large global arrays: without LTO, Clang writes zero-filled globals into
// the object file byte by byte (a 38 MiB array took 37 s to build, 95 MiB over 200 s); with it a
// 191 MiB array builds in about the same 5 s as a small program. Thin rather than full LTO:
// full LTO cut the deepest recursion that fits in the browser's stack by about a quarter.
export const COMPILE_FLAGS = ['-std=c++20', '-O2', '-flto=thin', '-Wall', '-Wextra', '-DONLINE_JUDGE', '-fno-exceptions', '-I.', '-lc-printscan-long-double'];

export const clangArgs = (memoryMb: number) => [
  'clang++', 'main.cpp', '-o', 'main.wasm', ...COMPILE_FLAGS,
  `-Wl,-z,stack-size=${stackMb(memoryMb) * 1048576}`, `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`,
];
