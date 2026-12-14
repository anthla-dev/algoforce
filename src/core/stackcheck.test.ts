import { describe, expect, it } from 'vitest';
import { ConsoleStdout, File, OpenFile, WASI } from '@bjorn3/browser_wasi_shim';
import * as yowasp from '@yowasp/clang';
import { clangArgs } from './toolchain';
import STDCXX_H from '../workers/stdc++.h?raw';
import { addStackCheck, OVERFLOW_FLAG } from './stackcheck';

type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, unknown>>;
const { runClang } = yowasp as unknown as { runClang: RunClang };

async function build(source: string): Promise<Uint8Array> {
  const out = await runClang(clangArgs(256, 'c++23'), { 'main.cpp': source, bits: { 'stdc++.h': STDCXX_H } }, { stdout: null, stderr: null });
  return out['main.wasm'] as Uint8Array;
}

async function run(wasm: Uint8Array, input: string) {
  let stdout = '';
  const runtime = new WASI([], [], [
    new OpenFile(new File(new TextEncoder().encode(input))),
    new ConsoleStdout((b) => { stdout += new TextDecoder().decode(b); }),
    new ConsoleStdout(() => {}),
  ]);
  const instance = await WebAssembly.instantiate(await WebAssembly.compile(wasm as BufferSource), { wasi_snapshot_preview1: runtime.wasiImport as never });
  let error = '';
  try { runtime.start(instance as never); } catch (e) { error = String((e as Error).message); }
  const flag = instance.exports[OVERFLOW_FLAG] as WebAssembly.Global | undefined;
  return { stdout, error, overflowed: flag?.value === 1 };
}

const DEEP = `#include <bits/stdc++.h>
char *volatile sink;
int deep(int d) { char buf[65536]; sink = buf; buf[0] = (char)d; if (d == 0) return 1; int r = deep(d - 1); buf[1] = (char)r; return buf[1] + 1; }
int main() { int n; std::cin >> n; std::cout << deep(n) << "\\n"; }`;
const LOCAL = `#include <bits/stdc++.h>
int main() { int n; std::cin >> n; volatile int a[MB_INTS]; for (int i = 0; i < MB_INTS; i += 4096) a[i] = i; std::cout << a[n] << "\\n"; }`;

describe('stack overflow check', () => {
  it('rejects input that is not a module', () => {
    expect(addStackCheck(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('turns stack overflow into a flagged trap and leaves normal runs alone', async () => {
    const plain = await build(DEEP);
    const checked = addStackCheck(plain);
    expect(checked).not.toBeNull();

    const ok = await run(checked!, '300\n');
    expect(ok).toEqual({ stdout: '45\n', error: '', overflowed: false });

    const over = await run(checked!, '2000\n');
    expect(over.overflowed).toBe(true);
    expect(over.error).toMatch(/unreachable/);

    const unchecked = await run(plain, '2000\n');
    expect(unchecked.overflowed).toBe(false);
    expect(unchecked.error).toMatch(/out of bounds/);
  }, 120_000);

  it('handles a large local array in main', async () => {
    const fits = addStackCheck(await build(LOCAL.replaceAll('MB_INTS', '10000000')))!;
    expect(await run(fits, '8192\n')).toEqual({ stdout: '8192\n', error: '', overflowed: false });
    const tooBig = addStackCheck(await build(LOCAL.replaceAll('MB_INTS', '20000000')))!;
    expect((await run(tooBig, '8192\n')).overflowed).toBe(true);
  }, 120_000);
});
