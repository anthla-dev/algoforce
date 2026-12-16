import { SOURCE } from './files';
import { KB, MB, maxMemoryBytes, stackMb } from './limits';
import { standardLabel, type Standard } from './problem';

export const CLANG = `Clang ${__CLANG_VERSION__.split('.')[0]}`;

export const languageName = (std: Standard) => `${standardLabel(std)} (${CLANG}, in your browser)`;

export const PROGRAM = 'main.wasm';

export const LIBRARY_FLAGS = ['-fno-exceptions', '-I.', '-lc-printscan-long-double'];

export const GCC_EXTENSION_FLAGS = ['-Wno-vla-cxx-extension'];

export const memoryFlags = (memoryMb: number) => [
  `-Wl,-z,stack-size=${stackMb(memoryMb) * MB}`,
  `-Wl,--max-memory=${maxMemoryBytes(memoryMb)}`,
];

export const ASAN_RUNTIME = 'skeletal-asan.o';

export const ASAN_RUNTIME_ARGS = ['clang', '-c', 'asan.c', '-o', ASAN_RUNTIME, '-O2', '-fno-delete-null-pointer-checks'];

export const UBSAN_RUNTIME = 'skeletal-ubsan.o';

export const UBSAN_RUNTIME_ARGS = ['clang', '-c', 'ubsan.c', '-o', UBSAN_RUNTIME, '-O2'];

const ASAN_WRAPPED = ['malloc', 'free', 'calloc', 'realloc', 'aligned_alloc', 'posix_memalign', 'malloc_usable_size'];
const PAGE = 64 * KB;

export const asanShadowBytes = (memoryMb: number) => Math.ceil(maxMemoryBytes(memoryMb) / 7 / PAGE) * PAGE;

export const asanFlags = (memoryMb: number) => {
  const shadow = asanShadowBytes(memoryMb);
  return [
    ASAN_RUNTIME,
    '-fsanitize-address-use-after-return=never',
    `-Wl,-z,stack-size=${stackMb(memoryMb) * MB}`,
    `-Wl,--max-memory=${Math.min(4096 * MB, shadow + maxMemoryBytes(memoryMb))}`,
    '-Wl,--no-stack-first',
    `-Wl,--global-base=${shadow}`,
    '-Wl,--export=__stack_low',
    '-Wl,--export=__global_base',
    ...ASAN_WRAPPED.map((name) => `-Wl,--wrap=${name}`),
  ];
};

export const clangArgs = (memoryMb: number, std: Standard) => [
  'clang++', SOURCE, '-o', PROGRAM, `-std=${std}`,
  '-O2', '-flto=thin', '-Wall', '-Wextra', ...GCC_EXTENSION_FLAGS, '-DONLINE_JUDGE', ...LIBRARY_FLAGS,
  ...memoryFlags(memoryMb),
];
