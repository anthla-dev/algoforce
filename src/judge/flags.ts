import type { Standard } from '../types';
import { maxMemoryBytes, stackMb } from './limits';

export const COMPILE_FLAGS = ['-O2', '-flto=thin', '-Wall', '-Wextra', '-DONLINE_JUDGE', '-fno-exceptions', '-I.', '-lc-printscan-long-double'];

export const clangArgs = (memoryMb: number, std: Standard) => [
  'clang++', 'main.cpp', '-o', 'main.wasm', `-std=${std}`, ...COMPILE_FLAGS,
  `-Wl,-z,stack-size=${stackMb(memoryMb) * 1048576}`, `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`,
];
