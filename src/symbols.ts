export interface Scope {
  kind: 'function' | 'type' | 'namespace';
  name: string;
}

const HEADER_CHARS = 300;

const NOT_FUNCTIONS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'sizeof', 'decltype', 'alignof', 'noexcept', 'requires']);

function scopeFor(header: string): Scope | null {
  const h = header.replace(/\s+/g, ' ').trim();
  const type = /^.*\b(struct|class|union|enum(?: class| struct)?|namespace)\s+([A-Za-z_]\w*)[^()]*$/.exec(h);
  if (type) return { kind: type[1] === 'namespace' ? 'namespace' : 'type', name: type[2] };
  const fn = /(~?[A-Za-z_]\w*(?:\s*::\s*~?[A-Za-z_]\w*)*|operator\s*\S+?)\s*\([^;]*\)\s*(?:const\b|noexcept\b|override\b|final\b|mutable\b|->[^{;]*|\s)*$/.exec(h);
  if (!fn) return null;
  const name = fn[1].replace(/\s+/g, '');
  const last = name.split('::').pop()!;
  if (NOT_FUNCTIONS.has(last)) return null;
  // A lambda's parameter list follows a capture list, which ends with ']'.
  if (/\]\s*$/.test(h.slice(0, fn.index))) return null;
  return { kind: 'function', name: `${name}()` };
}

/** The functions, types and namespaces that enclose `offset`, outermost first, like VS Code's breadcrumbs. */
export function enclosingScopes(source: string, offset: number): Scope[] {
  const stack: (Scope | null)[] = [];
  let header = '';
  let i = 0;
  const end = Math.min(offset, source.length);
  while (i < end) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      const nl = source.indexOf('\n', i);
      i = nl < 0 ? end : nl;
      continue;
    }
    if (c === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      i = close < 0 ? end : close + 2;
      continue;
    }
    if (c === '"' || c === '\'') {
      i++;
      while (i < end && source[i] !== c && source[i] !== '\n') i += source[i] === '\\' ? 2 : 1;
      i++;
      header += c === '"' ? '""' : "''";
      continue;
    }
    if (c === '#' && /(^|\n)[ \t]*$/.test(source.slice(Math.max(0, i - 80), i))) {
      const nl = source.indexOf('\n', i);
      i = nl < 0 ? end : nl;
      header = '';
      continue;
    }
    if (c === '{') {
      // Only the end of the text before a brace can name it. Looking at all of it let a long run of calls or
      // keywords make the matching take seconds, on every cursor move.
      stack.push(scopeFor(header.slice(-HEADER_CHARS)));
      header = '';
    } else if (c === '}') {
      stack.pop();
      header = '';
    } else if (c === ';') {
      header = '';
    } else {
      header += c;
    }
    i++;
  }
  return stack.filter((s): s is Scope => s !== null);
}
