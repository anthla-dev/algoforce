import { describe, expect, it } from 'vitest';
import { enclosingScopes } from './symbols';

const at = (source: string, marker = '|') => {
  const offset = source.indexOf(marker);
  return enclosingScopes(source.replace(marker, ''), offset).map((s) => s.name);
};

describe('breadcrumb scopes', () => {
  it('finds the function around the cursor', () => {
    expect(at('#include <bits/stdc++.h>\nint main() {\n    int w;\n    |\n}\n')).toEqual(['main()']);
    expect(at('int main() {\n}\n|')).toEqual([]);
  });

  it('ignores loops, ifs and lambdas but keeps the function they are in', () => {
    const src = 'void solve() {\n  for (int i = 0; i < n; i++) {\n    if (a[i] > 0) {\n      auto f = [&](int x) {\n |  };\n    }\n  }\n}';
    expect(at(src)).toEqual(['solve()']);
  });

  it('nests types, namespaces and methods', () => {
    const src = 'namespace lib {\ntemplate <class T> struct Seg {\n  T query(int l, int r) const {\n    |\n  }\n};\n}';
    expect(at(src)).toEqual(['lib', 'Seg', 'query()']);
  });

  it('is not fooled by braces in strings, characters, comments or macros', () => {
    const src = '#define LOOP {\nint main() {\n  // }\n  /* } */\n  string s = "}";\n  char c = \'}\';\n  |\n}';
    expect(at(src)).toEqual(['main()']);
  });

  it('names operators and out-of-class definitions', () => {
    expect(at('bool operator<(const P& a, const P& b) {\n|\n}')).toEqual(['operator<()']);
    expect(at('void Graph::dfs(int u) {\n|\n}')).toEqual(['Graph::dfs()']);
  });
});
