import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHEERPX_URL, LINUX_HOSTS } from '../src/core/linux';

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
  it('keep the page cross-origin isolated, which Linux and typed program input need', () => {
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
  });

  it('let in scripts only from the site and the pinned Linux engine’s host, with no eval and no inline scripts', () => {
    expect(policy.get('script-src')).toEqual(["'self'", "'wasm-unsafe-eval'", new URL(CHEERPX_URL).origin]);
    expect(policy.get('default-src')).toEqual(["'self'"]);
    expect(policy.get('worker-src')).toEqual(["'self'", 'blob:']);
  });

  it('let the page talk only to the site and the Linux engine’s and disk’s hosts', () => {
    expect(policy.get('connect-src')).toEqual(["'self'", 'data:', 'blob:', ...LINUX_HOSTS]);
    const outside = [...policy.values()].flat().filter((v) => /^(https?|wss?):/.test(v));
    expect(new Set(outside)).toEqual(new Set(LINUX_HOSTS));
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
