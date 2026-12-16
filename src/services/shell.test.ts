import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENV, bashrc } from '../core/linux';
import { Shell, type LinuxPlatform } from './shell';

interface Options {
  startedBefore?: boolean;
  isolated?: boolean;
  loadFails?: boolean;
  wssFails?: boolean;
}

function machine(options: Options = {}) {
  const output: (string | Uint8Array)[] = [];
  const data = new Map<string, string | Uint8Array>();
  const writes: string[] = [];
  const events: string[] = [];
  const disks: string[] = [];
  const keys: number[] = [];
  const runs: { file: string; args: string[]; options: unknown }[] = [];
  const exits: (() => void)[] = [];
  const changes = new Set<() => void>();
  const state = {
    source: 'int main() {}\n',
    files: { in1: '1 2\n', 'bad/name': 'x' } as Record<string, string>,
    size: { cols: 80, rows: 24 },
    loads: 0,
    remembered: 0,
    cache: '',
    created: null as Record<string, unknown> | null,
    console: null as null | { write: (b: Uint8Array, vt: number) => void; cols: number; rows: number },
    blocked: null as null | ((url: string, directive: string) => void),
  };
  const linux = {
    setCustomConsole: (write: (b: Uint8Array, vt: number) => void, cols: number, rows: number) => {
      state.console = { write, cols, rows };
      return (key: number) => {
        keys.push(key);
        events.push(`key ${String.fromCharCode(key)}`);
      };
    },
    run: (file: string, args: string[], opts: unknown) => {
      runs.push({ file, args, options: opts });
      return new Promise<{ status: number }>((resolve) => exits.push(() => resolve({ status: 0 })));
    },
  };
  const engine = {
    CloudDevice: {
      create: async (url: string) => {
        disks.push(url);
        if (options.wssFails && url.startsWith('wss:')) throw new Error('no websocket');
        return { kind: 'block' as const };
      },
    },
    IDBDevice: { create: async (name: string) => ((state.cache = name), { kind: 'block' as const }) },
    OverlayDevice: { create: async () => ({ kind: 'block' as const }) },
    DataDevice: {
      create: async () => ({
        writeFile: async (path: string, text: string | Uint8Array) => {
          await new Promise((r) => setTimeout(r, 1));
          if (data.has(path)) throw new Error('Unable to add file');
          data.set(path, text);
          writes.push(path);
          events.push(`write ${path}`);
        },
      }),
    },
    Linux: { create: async (opts: Record<string, unknown>) => ((state.created = opts), linux) },
  };
  const platform: LinuxPlatform = {
    load: async () => {
      state.loads++;
      if (options.loadFails) throw new Error('blocked');
      return engine;
    },
    isolated: () => options.isolated ?? true,
    onBlocked: (report) => {
      state.blocked = report;
    },
    startedBefore: () => options.startedBefore ?? true,
    rememberStart: () => {
      state.remembered++;
    },
  };
  const shell = new Shell({
    write: (d) => output.push(d),
    size: () => state.size,
    source: () => state.source,
    files: () => state.files,
    onChange: (listener) => {
      changes.add(listener);
      return () => changes.delete(listener);
    },
  }, platform);
  const change = (patch: { source?: string; files?: Record<string, string> }) => {
    Object.assign(state, patch);
    for (const l of changes) l();
  };
  const text = () => output.map((o) => (typeof o === 'string' ? o : new TextDecoder().decode(o))).join('');
  return { shell, state, output, data, writes, events, disks, keys, runs, exits, change, text };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Linux shell', () => {
  it('boots Debian with only the disk, the editor files and the kernel’s own file systems, and no network', async () => {
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    expect(m.state.created).toEqual({
      mounts: [
        { type: 'ext2', path: '/', dev: { kind: 'block' } },
        { type: 'dir', path: '/skeletal', dev: expect.any(Object) },
        { type: 'devs', path: '/dev' },
        { type: 'devpts', path: '/dev/pts' },
        { type: 'proc', path: '/proc' },
        { type: 'sys', path: '/sys' },
      ],
    });
    expect(m.disks).toEqual(['wss://disks.webvm.io/debian_bookworm_10122026.ext2']);
    expect(m.state.cache).toBe('skeletal-linux');
    expect(m.runs[0]).toEqual({ file: '/bin/bash', args: ['--rcfile', '/skeletal/@bashrc', '-i'], options: { env: ENV, cwd: '/home/user', uid: 1000, gid: 1000 } });
    expect(Object.fromEntries(m.data)).toEqual({
      '/@bashrc': bashrc(),
      '/@size@1': '80 24\n',
      '/main.cpp@1': 'int main() {}\n',
      '/in1@1': '1 2\n',
      '/@list@1': 'main.cpp@1\nin1@1\n',
    });
    expect([m.state.console?.cols, m.state.console?.rows]).toEqual([80, 24]);
    expect(m.text()).toContain('Loading the Linux engine…');
    expect(m.text()).toMatch(/Starting Linux…\x1b\[0m\r\x1b\[K\x1b\[2m\x1b\[0m$/);
  });

  it('waits for Enter the first time, before loading anything, and remembers that Linux was started', async () => {
    const m = machine({ startedBefore: false });
    m.shell.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(m.text()).toBe('\x1b[2mPress Enter to start Debian Linux, downloaded from Leaning Technologies.\x1b[0m');
    m.shell.receive('ls');
    await new Promise((r) => setTimeout(r, 20));
    expect([m.state.loads, m.state.remembered, m.keys]).toEqual([0, 0, []]);
    m.shell.receive('\r');
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    expect([m.state.loads, m.state.remembered, m.keys]).toEqual([1, 1, []]);
    expect(m.text()).toContain('\r\x1b[K\x1b[2mLoading the Linux engine…');
  });

  it('starts once, however often it is asked', async () => {
    const m = machine();
    m.shell.start();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    expect(m.state.loads).toBe(1);
  });

  it('passes keystrokes in and copies the console’s output out', async () => {
    const m = machine();
    m.shell.receive('lost');
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.shell.receive('ls\r');
    await vi.waitFor(() => expect(m.keys).toEqual([108, 115, 13]));
    const buffer = new TextEncoder().encode('hi');
    m.state.console!.write(buffer, 1);
    m.state.console!.write(new TextEncoder().encode('screen'), 7);
    buffer[0] = 0;
    const last = m.output.at(-1) as Uint8Array;
    expect(new TextDecoder().decode(last)).toBe('hi');
  });

  it('writes each change as a new version, since CheerpX can’t replace a file, and only what changed', async () => {
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.writes.length = 0;
    for (const [i, source] of ['int main() { }\n', 'int main() { return 0; }\n'].entries()) {
      m.change({ source });
      m.shell.receive('x');
      await vi.waitFor(() => expect(m.keys).toHaveLength(i + 1));
    }
    expect(m.writes).toEqual(['/main.cpp@2', '/@list@2', '/main.cpp@3', '/@list@3']);
    expect(m.data.get('/main.cpp@3')).toBe('int main() { return 0; }\n');
    expect(m.data.get('/@list@3')).toBe('main.cpp@3\nin1@1\n');
    m.change({ files: { in1: '1 2\n', in2: '' } });
    m.shell.receive('x');
    await vi.waitFor(() => expect(m.data.get('/@list@4')).toBe('main.cpp@3\nin1@1\nin2@1\n'));
    m.change({ files: { in2: '' } });
    m.shell.receive('x');
    await vi.waitFor(() => expect(m.data.get('/@list@5')).toBe('main.cpp@3\nin2@1\n'));
    expect(m.writes.slice(4)).toEqual(['/in2@1', '/@list@4', '/@list@5']);
    expect([...m.data.keys()].some((k) => k.includes('bad'))).toBe(false);
    expect(m.text()).not.toContain("Couldn't update");
  });

  it('writes the editor’s changes only when the terminal is used, and before passing the keystroke on', async () => {
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.events.length = 0;
    for (let i = 0; i < 20; i++) m.change({ source: `int main() { return ${i}; }\n` });
    await new Promise((r) => setTimeout(r, 20));
    expect(m.events).toEqual([]);
    m.shell.receive('a');
    m.shell.receive('\r');
    await vi.waitFor(() => expect(m.keys).toEqual([97, 13]));
    expect(m.events).toEqual(['write /main.cpp@2', 'write /@list@2', 'key a', 'key \r']);
    expect(m.data.get('/main.cpp@2')).toBe('int main() { return 19; }\n');
  });

  it('tells bash the new size when the terminal is resized', async () => {
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.writes.length = 0;
    m.shell.resize();
    m.state.size = { cols: 120, rows: 40 };
    m.shell.resize();
    await vi.waitFor(() => expect(m.data.get('/@size@2')).toBe('120 40\n'));
    expect(m.writes).toEqual(['/@size@2']);
  });

  it('falls back to plain https when the disk’s websocket fails', async () => {
    const m = machine({ wssFails: true });
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    expect(m.disks).toEqual(['wss://disks.webvm.io/debian_bookworm_10122026.ext2', 'https://disks.webvm.io/debian_bookworm_10122026.ext2']);
  });

  it('says why when it can’t start', async () => {
    const notIsolated = machine({ isolated: false });
    notIsolated.shell.start();
    await vi.waitFor(() => expect(notIsolated.text()).toContain("Linux couldn't start: this page isn’t cross-origin isolated"));
    expect(notIsolated.state.loads).toBe(0);

    const offline = machine({ loadFails: true });
    offline.shell.start();
    await vi.waitFor(() => expect(offline.text()).toContain("Linux couldn't start: couldn’t load the Linux engine from cxrtnc.leaningtech.com"));
    offline.shell.receive('x');
    expect(offline.keys).toEqual([]);
  });

  it('starts a new bash when one exits, and gives up if bash dies right away', async () => {
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 5000));
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.exits[0]();
    await vi.waitFor(() => expect(m.runs).toHaveLength(2));
    expect(m.text()).toContain('bash exited, so a new one was started.');

    vi.spyOn(performance, 'now').mockImplementation(() => now);
    for (let i = 1; i <= 3; i++) {
      await vi.waitFor(() => expect(m.runs).toHaveLength(i + 1));
      m.exits[i]();
    }
    await vi.waitFor(() => expect(m.text()).toContain("Linux couldn't start: bash keeps exiting as soon as it starts"));
  });

  it('names what the security policy blocked, once each, without letting the address write control codes', async () => {
    const m = machine();
    m.shell.start();
    await vi.waitFor(() => expect(m.runs).toHaveLength(1));
    m.state.blocked!('https://evil.example/\x1b]52;c;aGk=\x07', 'connect-src');
    m.state.blocked!('https://evil.example/\x1b]52;c;aGk=\x07', 'connect-src');
    const reports = m.text().split("The site's security policy blocked ");
    expect(reports).toHaveLength(2);
    expect(reports[1]).toMatch(/^https:\/\/evil\.example\/\]52;c;aGk= \(connect-src\)\.\x1b\[0m\r\n$/);
  });
});
