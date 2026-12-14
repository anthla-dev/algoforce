import { SOURCE } from './files';
import { MB, maxMemoryBytes, stackMb } from './limits';
import { standardLabel, type Standard } from './problem';

export const CLANG = `Clang ${__CLANG_VERSION__.split('.')[0]}`;

export const languageName = (std: Standard) => `${standardLabel(std)} (${CLANG}, in your browser)`;

export const PROGRAM = 'main.wasm';

export const LIBRARY_FLAGS = ['-fno-exceptions', '-I.', '-lc-printscan-long-double'];

export const memoryFlags = (memoryMb: number) => [
  `-Wl,-z,stack-size=${stackMb(memoryMb) * MB}`,
  `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`,
];

export const clangArgs = (memoryMb: number, std: Standard) => [
  'clang++', SOURCE, '-o', PROGRAM, `-std=${std}`,
  '-O2', '-flto=thin', '-Wall', '-Wextra', '-DONLINE_JUDGE', ...LIBRARY_FLAGS,
  ...memoryFlags(memoryMb),
];
