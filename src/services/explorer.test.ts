import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPILE_URL } from '../core/explorer';
import { CANCELLED, send } from './explorer';

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers }));

afterEach(() => vi.unstubAllGlobals());

describe('the Compiler Explorer client', () => {
  it('posts JSON to Compiler Explorer without cookies or a referrer, and reads the answer', async () => {
    const fetch = respond(200, { code: 0, stderr: [{ text: '<source>:1:1: warning: w' }] });
    vi.stubGlobal('fetch', fetch);
    const answer = await send({ source: 'x' }, 'main.cpp').result;
    expect(answer).toMatchObject({ code: 0, stderr: 'main.cpp:1:1: warning: w\n' });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(COMPILE_URL);
    expect(init).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: '{"source":"x"}',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  });

  it('explains busy, too-big, broken and refused requests', async () => {
    const cases: [number, Record<string, string>, string][] = [
      [429, { 'Retry-After': '7' }, 'Compiler Explorer (godbolt.org) is busy; try again in 7 s'],
      [429, {}, 'Compiler Explorer (godbolt.org) is busy; try again in a moment'],
      [413, {}, 'the code and input are too big for Compiler Explorer (godbolt.org) to take'],
      [502, {}, 'Compiler Explorer (godbolt.org) had a problem (HTTP 502); try again in a moment'],
      [400, {}, 'Compiler Explorer (godbolt.org) turned the request down (HTTP 400)'],
    ];
    for (const [status, headers, error] of cases) {
      vi.stubGlobal('fetch', respond(status, 'nope', headers));
      expect(await send({}, 'main.cpp').result).toEqual({ error });
    }
  });

  it('says so when the site can’t be reached or answers with something else', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await send({}, 'main.cpp').result).toEqual({ error: "couldn't reach Compiler Explorer (godbolt.org); check your connection. Run works without it." });
    vi.stubGlobal('fetch', respond(200, '<html>'));
    expect(await send({}, 'main.cpp').result).toEqual({ error: "Compiler Explorer (godbolt.org)'s answer was cut off or wasn't JSON; try again" });
    vi.stubGlobal('fetch', respond(200, { asm: [] }));
    expect(await send({}, 'main.cpp').result).toEqual({ error: "Compiler Explorer (godbolt.org) sent an answer Skeletal couldn't read" });
  });

  it('stops the request when cancelled', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })));
    const job = send({}, 'main.cpp');
    job.cancel();
    expect(await job.result).toEqual({ error: CANCELLED });
  });
});
