import { maxMemoryBytes, stackMb } from './limits';

export const COMPILE_FLAGS = ['-std=c++20', '-O2', '-flto=thin', '-Wall', '-Wextra', '-DONLINE_JUDGE', '-fno-exceptions', '-I.', '-lc-printscan-long-double'];

export const clangArgs = (memoryMb: number) => [
  'clang++', 'main.cpp', '-o', 'main.wasm', ...COMPILE_FLAGS,
  `-Wl,-z,stack-size=${stackMb(memoryMb) * 1048576}`, `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`,
];
