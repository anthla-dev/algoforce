import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPILE_URL } from '../src/core/explorer';

const EXPLORER = new URL(COMPILE_URL).origin;

const headers = Object.fromEntries(
  readFileSync('public/_headers', 'utf8')
    .split('\n/clang/*')[0]
    .split('\n')
    .map((line) => /^\s+([\w-]+):\s*(.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => [m[1], m[2]]),
);

const policy = new Map(
  headers['Content-Security-Policy'].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([name, ...values]) => [name, values]),
);

describe('the security headers', () => {
  it('keep the page cross-origin isolated, so no other site’s window or resource shares its process', () => {
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
  });

  it('let in scripts only from the site, with no eval and no inline scripts', () => {
    expect(policy.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('worker-src')).toEqual(["'self'", 'blob:']);
  });

  it('let the page talk only to the site and Compiler Explorer, which the terminal compiles and runs on', () => {
    expect(policy.get('connect-src')).toEqual(["'self'", 'data:', 'blob:', EXPLORER]);
    expect(EXPLORER).toBe('https://godbolt.org');
    const outside = [...policy.values()].flat().filter((v) => /^(https?|wss?):/.test(v));
    expect(outside).toEqual([EXPLORER]);
  });

  it('still refuse framing, plugins, base tags and form posts', () => {
    expect(policy.get('frame-ancestors')).toEqual(["'none'"]);
    expect(policy.get('object-src')).toEqual(["'none'"]);
    expect(policy.get('base-uri')).toEqual(["'none'"]);
    expect(policy.get('form-action')).toEqual(["'none'"]);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
  });
});
