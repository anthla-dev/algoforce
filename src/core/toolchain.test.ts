import { describe, expect, it } from 'vitest';
import * as yowasp from '@yowasp/clang';
import STDCXX_H from '../workers/stdc++.h?raw';
import { clangArgs } from './toolchain';

type RunClang = (args: string[], files: Record<string, unknown>, opts: Record<string, unknown>) => Promise<Record<string, unknown>>;
const { runClang } = yowasp as unknown as { runClang: RunClang };

const VLA_SOURCE = `#include <bits/stdc++.h>
using namespace std;
int main() {
  int n;
  cin >> n;
  int a[n];
  vector<int> adj[n];
  for (int i = 0; i < n; i++) { cin >> a[i]; adj[i].push_back(a[i]); }
  cout << adj[n - 1].size() << '\\n';
}
`;

describe('the Run button’s compile', () => {
  it('accepts variable-length arrays without a warning, as g++ does', async () => {
    let log = '';
    const sink = (b: Uint8Array | null) => { if (b) log += new TextDecoder().decode(b); };
    await runClang([...clangArgs(256, 'c++23'), '-fsyntax-only', '-Wno-unused-command-line-argument', '-fno-color-diagnostics'],
      { 'main.cpp': VLA_SOURCE, bits: { 'stdc++.h': STDCXX_H } }, { stdout: sink, stderr: sink });
    expect(log).toBe('');
    expect(clangArgs(256, 'c++23').indexOf('-Wno-vla-cxx-extension')).toBeGreaterThan(clangArgs(256, 'c++23').indexOf('-Wextra'));
  }, 120_000);
});
