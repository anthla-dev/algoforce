import { describe, expect, it } from 'vitest';
import { ConsoleStdout, File, OpenFile, WASI, WASIProcExit } from '@bjorn3/browser_wasi_shim';
import * as yowasp from '@yowasp/clang';
import STDCXX_H from '../workers/stdc++.h?raw';
import ASAN_C from '../workers/asan.c?raw';
import UBSAN_C from '../workers/ubsan.c?raw';
import { backtrace } from './backtrace';
import { planCompile } from './gpp';
import { addStackCheck, OVERFLOW_FLAG } from './stackcheck';
import { ASAN_RUNTIME, ASAN_RUNTIME_ARGS, PROGRAM, UBSAN_RUNTIME, UBSAN_RUNTIME_ARGS } from './toolchain';

type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, unknown>>;
const { runClang } = yowasp as unknown as { runClang: RunClang };

const PROGRAM_SOURCE = `#include <algorithm>
#include <climits>
#include <cstdint>
#include <cstdlib>
#include <deque>
#include <iostream>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>
using namespace std;
int table[100];
int *escaped;
int *nothing;
char *volatile sink;
__attribute__((noinline)) void touch(int *a, int i) { a[i] = 7; }
__attribute__((noinline)) int deep(int d) { char buf[65536]; sink = buf; buf[0] = (char)d; return d ? deep(d - 1) + buf[0] : 0; }
int main() {
  int mode, n;
  cin >> mode >> n;
  cout << "start" << endl;
  if (mode == 0) {
    vector<long long> v(n);
    for (int i = 0; i < n; i++) v[i] = 1LL * i * i % 1000003;
    sort(v.begin(), v.end());
    map<long long, int> m;
    for (auto x : v) m[x % 97]++;
    string s;
    for (int i = 0; i < n; i++) s += char('a' + i % 26);
    deque<int> d;
    for (int i = 0; i < n; i++) { d.push_back(i); if (i % 3 == 0) d.pop_front(); }
    unordered_map<int, int> um;
    for (int i = 0; i < n; i++) um[i * 7] = i;
    int *c = (int *)calloc(n, sizeof(int));
    c = (int *)realloc(c, 2 * n * sizeof(int));
    c[2 * n - 1] = 5;
    struct alignas(64) Wide { int x; };
    Wide *w = new Wide[3];
    w[2].x = (int)((uintptr_t)w % 64);
    int vla[n];
    vla[n - 1] = 3;
    cout << v.back() << ' ' << m.size() << ' ' << s.size() << ' ' << d.size() << ' ' << um.size() << ' ' << c[2 * n - 1] << ' ' << w[2].x << ' ' << vla[n - 1] << '\\n';
    free(c);
    delete[] w;
  }
  if (mode == 1) { int *a = new int[n]; touch(a, n); cout << a[0]; }
  if (mode == 2) { vector<int> v(n); v[n + 2] = 1; cout << v[0]; }
  if (mode == 3) { int *a = new int[n]; delete[] a; cout << a[1]; }
  if (mode == 4) { int a[10]; touch(a, n); cout << a[0]; }
  if (mode == 5) { table[n] = 1; cout << table[0]; }
  if (mode == 6) cout << nothing[n];
  if (mode == 7) { int *p = (int *)malloc(n); sink = (char *)p; free(p); free(p); }
  if (mode == 8) { { int x = n; escaped = &x; } cout << *escaped; }
  if (mode == 9) { int a[n]; for (int i = 0; i <= n; i++) a[i] = i; cout << a[1]; }
  if (mode == 10) cout << deep(n);
  if (mode == 11) { vector<char *> keep; for (int i = 0; i < n; i++) { keep.push_back(new char[1 << 20]); keep.back()[0] = 1; } cout << keep.size(); }
  if (mode == 12) { int x = n; cout << x + INT_MAX; }
  if (mode == 13) { int a; free(&a); }
  cout << "\\n";
}`;

const UB_SOURCE = `#include <climits>
#include <cstring>
#include <iostream>
using namespace std;
struct alignas(8) Wide { long long v; };
__attribute__((noinline)) int pick(int x) { if (x > 1000) return x; }
int main() {
  int n, z, m;
  cin >> n >> z >> m;
  int a[n];
  int hits = 0;
  for (int i = 0; i < n; i++) { a[i] = i; if (a[n] >= 0) hits++; }
  int sum = n + INT_MAX;
  int shifted = 1 << (n + 40);
  int negative = 1 << m;
  long long wide = n * LLONG_MAX;
  double d = 1e30 * n;
  int cast = (int)d;
  bool flag;
  unsigned char raw = 7;
  memcpy(&flag, &raw, 1);
  int zeros = __builtin_ctz(z);
  char buf[16] = {};
  Wide *w = (Wide *)(buf + 1);
  int *p = z ? &n : nullptr;
  int b[z];
  cout << hits << ' ' << sum << ' ' << shifted << ' ' << negative << ' ' << wide << ' ' << cast << ' ' << (flag ? 1 : 2) << ' ' << zeros << ' ' << w->v << ' ' << *p << ' ' << sizeof b << endl;
  return pick(n);
}`;

const built = new Map<string, Promise<Uint8Array>>();
let runtimes: Promise<Record<string, unknown>> | null = null;
const build = (flags: string[], source = PROGRAM_SOURCE) => {
  const key = `${flags.join(' ')}\n${source}`;
  if (!built.has(key)) built.set(key, compile(flags, source));
  return built.get(key)!;
};

const runtimeObjects = () => (runtimes ??= Promise.all([
  runClang(ASAN_RUNTIME_ARGS, { 'asan.c': ASAN_C }, { stdout: null, stderr: null }),
  runClang(UBSAN_RUNTIME_ARGS, { 'ubsan.c': UBSAN_C }, { stdout: null, stderr: null }),
]).then(([asan, ubsan]) => ({ [ASAN_RUNTIME]: asan[ASAN_RUNTIME], [UBSAN_RUNTIME]: ubsan[UBSAN_RUNTIME] })));

async function compile(flags: string[], source: string): Promise<Uint8Array> {
  const plan = planCompile('g++', ['main.cpp', '-o', 'main', '-O2', ...flags], { memoryMb: 256, std: 'c++23' });
  if ('error' in plan) throw new Error(plan.error);
  const runtime = await runtimeObjects();
  let log = '';
  const sink = (b: Uint8Array | null) => { if (b) log += new TextDecoder().decode(b); };
  try {
    const out = await runClang(plan.args, { 'main.cpp': source, ...runtime, bits: { 'stdc++.h': STDCXX_H } }, { stdout: sink, stderr: sink });
    return addStackCheck(out[PROGRAM] as Uint8Array)!;
  } catch (err) {
    throw new Error(`${err}\n${log}`);
  }
}

async function run(wasm: Uint8Array, input: string) {
  let stdout = '';
  let stderr = '';
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  const err = new ConsoleStdout((b) => { stderr += decode(b); });
  const runtime = new WASI(['main'], [], [new OpenFile(new File(new TextEncoder().encode(input))), new ConsoleStdout((b) => { stdout += decode(b); }), err]);
  const imports = {
    wasi_snapshot_preview1: runtime.wasiImport as never,
    skeletal: { backtrace: () => { err.fd_write(new TextEncoder().encode(backtrace(new Error().stack ?? ''))); } },
  };
  const instance = await WebAssembly.instantiate(await WebAssembly.compile(wasm as BufferSource), imports);
  let exit = 0;
  let trap = '';
  try {
    exit = runtime.start(instance as never);
  } catch (e) {
    if (e instanceof WASIProcExit) exit = e.code;
    else trap = String((e as Error).message);
  }
  const overflowed = (instance.exports[OVERFLOW_FLAG] as WebAssembly.Global | undefined)?.value === 1;
  const memory = (instance.exports.memory as WebAssembly.Memory).buffer.byteLength;
  const shadow = ((instance.exports.__global_base as WebAssembly.Global | undefined)?.value ?? 0) as number;
  return { exit, trap, stdout, stderr, overflowed, memory, shadow };
}

describe('AddressSanitizer', () => {
  it('runs correct code as usual and catches each kind of memory bug', async () => {
    const wasm = await build(['-fsanitize=address']);
    const ok = await run(wasm, '0 2000\n');
    const plain = await run(await build([]), '0 2000\n');
    expect(ok).toMatchObject({ exit: 0, trap: '', stderr: '', stdout: plain.stdout });
    expect(plain.stdout).toMatch(/^start\n\d+ \d+ 2000 1333 2000 5 0 3\n\n$/);

    const report = async (mode: number, n: number) => {
      const r = await run(wasm, `${mode} ${n}\n`);
      expect([mode, r.exit, r.trap, r.stdout]).toEqual([mode, 1, '', 'start\n']);
      expect(r.stderr).toMatch(/^=+\n==1==ERROR: AddressSanitizer: /);
      expect(r.stderr).toMatch(/\nSUMMARY: AddressSanitizer: .*\n==1==ABORTING\n$/);
      return r.stderr;
    };

    const heap = await report(1, 10);
    expect(heap).toContain('AddressSanitizer: heap-buffer-overflow on address');
    expect(heap).toContain('WRITE of size 4 at');
    expect(heap).toMatch(/#0 0x[0-9a-f]+ in touch\(int\*, int\)\n {4}#1 0x[0-9a-f]+ in main\n/);
    expect(heap).toMatch(/is located 0 bytes after 40-byte region/);

    expect(await report(2, 10)).toMatch(/heap-buffer-overflow[\s\S]*is located 8 bytes after 40-byte region/);

    const freed = await report(3, 10);
    expect(freed).toContain('heap-use-after-free');
    expect(freed).toMatch(/READ of size 4[\s\S]*is located 4 bytes inside of 40-byte region[\s\S]*freed earlier/);

    const stack = await report(4, 10);
    expect(stack).toContain('stack-buffer-overflow');
    expect(stack).toMatch(/This frame has \d+ object\(s\):[\s\S]*'a' <== Memory access at offset \d+ overflows this variable/);

    expect(await report(5, 100)).toMatch(/global-buffer-overflow[\s\S]*0 bytes after global variable 'table' defined in 'main.cpp' \(0x[0-9a-f]+\) of size 400/);

    const nullPointer = await report(6, 3);
    expect(nullPointer).toContain('SEGV on unknown address 0x0000000c');
    expect(nullPointer).toContain('null pointer');

    expect(await report(7, 16)).toMatch(/attempting double-free[\s\S]*#0 0x[0-9a-f]+ in main/);
    expect(await report(8, 5)).toContain('stack-use-after-scope');
    expect(await report(9, 10)).toMatch(/dynamic-stack-buffer-overflow[\s\S]*past the end of a variable-length array/);
    expect(await report(13, 1)).toContain('attempting free on address which was not malloc()-ed');
  }, 180_000);

  it('still stops stack overflow, gives the program its whole memory limit, and leaves the shadow out of its memory', async () => {
    const wasm = await build(['-fsanitize=address']);
    const deep = await run(wasm, '10 2000\n');
    expect(deep.overflowed).toBe(true);
    expect(deep.trap).toMatch(/unreachable/);
    const shallow = await run(wasm, '10 300\n');
    expect([shallow.overflowed, shallow.trap, shallow.stdout]).toEqual([false, '', 'start\n862\n']);

    const big = await run(wasm, '11 200\n');
    expect([big.exit, big.stdout]).toEqual([0, 'start\n200\n']);
    expect(big.memory - big.shadow).toBeLessThan(330 * 2 ** 20);
    expect(big.shadow).toBeGreaterThanOrEqual(big.memory / 8);
  }, 180_000);

  it('works together with -fsanitize=undefined', async () => {
    const wasm = await build(['-fsanitize=address,undefined']);
    const overflow = await run(wasm, '12 5\n');
    expect([overflow.exit, overflow.trap, overflow.stdout]).toEqual([0, '', 'start\n-2147483644\n']);
    expect(overflow.stderr).toMatch(/^main\.cpp:\d+:\d+: runtime error: signed integer overflow: 5 \+ 2147483647 cannot be represented in type 'int'\n$/);
    const heap = await run(wasm, '1 10\n');
    expect([heap.exit, heap.trap]).toEqual([1, '']);
    expect(heap.stderr).toContain('heap-buffer-overflow');
    const vla = await run(wasm, '9 10\n');
    expect([vla.exit, vla.trap]).toEqual([1, '']);
    expect(vla.stderr).toMatch(/^main\.cpp:\d+:\d+: runtime error: index 10 out of bounds for type 'int\[n\]'\n=+\n==1==ERROR: AddressSanitizer: dynamic-stack-buffer-overflow/);
  }, 180_000);
});

describe('UndefinedBehaviorSanitizer', () => {
  it('reports each problem once, where it happened, like g++, and goes on', async () => {
    const r = await run(await build(['-fsanitize=undefined'], UB_SOURCE), '5 0 -1\n');
    expect([r.exit, r.trap]).toEqual([1, '']);
    expect(r.stdout).toMatch(/^\d+ -2147483644 \d+ -?\d+ 9223372036854775803 2147483647 [12] 32 0 -?\d+ 0\n$/);
    const lines = r.stderr.trimEnd().split('\n');
    for (const line of lines) expect(line).toMatch(/^main\.cpp:\d+:\d+: runtime error: /);
    expect(lines.map((l) => l.replace(/^main\.cpp:(\d+):\d+: runtime error: /, '$1 ').replace(/0x[0-9a-f]+/, 'ADDR'))).toEqual([
      "12 index 5 out of bounds for type 'int[n]'",
      "13 signed integer overflow: 5 + 2147483647 cannot be represented in type 'int'",
      "14 shift exponent 45 is too large for 32-bit type 'int'",
      '15 shift exponent -1 is negative',
      "16 signed integer overflow: 5 * 9223372036854775807 cannot be represented in type 'long long'",
      "18 5e+30 is outside the range of representable values of type 'int'",
      '22 passing zero to __builtin_ctz(), which is not a valid argument',
      '26 variable length array bound evaluates to non-positive value 0',
      "27 load of value 7, which is not a valid value for type 'bool'",
      "27 member access within misaligned address ADDR for type 'Wide', which requires 8 byte alignment",
      "27 load of misaligned address ADDR for type 'long long', which requires 8 byte alignment",
      "27 load of null pointer of type 'int'",
      '6 execution reached the end of a value-returning function without returning a value',
    ]);
  }, 180_000);

  it('stops at the first problem with -fno-sanitize-recover, with exit code 1', async () => {
    const r = await run(await build(['-fsanitize=undefined', '-fno-sanitize-recover=all'], UB_SOURCE), '5 0 -1\n');
    expect([r.exit, r.trap, r.stdout]).toEqual([1, '', '']);
    expect(r.stderr).toBe("main.cpp:12:47: runtime error: index 5 out of bounds for type 'int[n]'\n");
  }, 180_000);
});
