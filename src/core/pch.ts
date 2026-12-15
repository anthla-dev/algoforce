const PCH_PATH = 'bits/stdc++.h.pch';

const BITS_INCLUDE = /^#[ \t]*include[ \t]*<bits\/stdc\+\+\.h>/;
const SAFE_MACRO = /^[A-Z][A-Z0-9_]*$/;
const CHANGES_HEADERS = /^-(include|imacros|isystem|idirafter|iquote|isysroot|nostdinc|nostdlibinc|-sysroot)/;
const SPLICED = /\\[ \t\r]*$/;
const ADDRESS_SANITIZER = /^-fsanitize=(.*,)?address(,|$)/;

export function startsWithBitsInclude(source: string): boolean {
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '﻿' || /\s/.test(c)) i++;
    else if (source.startsWith('//', i)) {
      const end = source.indexOf('\n', i);
      const stop = end < 0 ? source.length : end;
      if (SPLICED.test(source.slice(i, stop))) return false;
      i = stop;
    } else if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 2;
    } else break;
  }
  return BITS_INCLUDE.test(source.slice(i, i + 64));
}

export function pchStandard(source: string, args: string[], standards: ReadonlySet<string>, headerNames: ReadonlySet<string>): string | null {
  let std: string | null = null;
  let optimize = '-O0';
  for (let i = 2; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('-std=')) std = a.slice('-std='.length);
    else if (a.startsWith('-O')) optimize = a;
    else if (CHANGES_HEADERS.test(a) || ADDRESS_SANITIZER.test(a)) return null;
    else if (/^-[DU]/.test(a)) {
      const macro = (a.length > 2 ? a.slice(2) : args[++i] ?? '').split('=')[0];
      if (!SAFE_MACRO.test(macro) || headerNames.has(macro)) return null;
    }
  }
  if (optimize !== '-O2' || !std || !standards.has(std)) return null;
  return startsWithBitsInclude(source) ? std : null;
}

export const withPch = (args: string[]) => [...args.slice(0, 2), '-include-pch', PCH_PATH, ...args.slice(2)];

export const isPchError = (log: string) => /precompiled (?:file|header)|PCH file|AST file/.test(log);
