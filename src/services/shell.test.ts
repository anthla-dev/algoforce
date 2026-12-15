import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Files } from '../core/files';
import { LIMITS, MB } from '../core/limits';
import type { Trap } from '../core/protocol';
import type { ExitInfo } from './process';
import { Shell } from './shell';

interface Behavior {
  stdout?: string;
  stderr?: string;
  exit?: number;
  trap?: Trap;
  wallMs?: number;
  memoryKb?: number;
}

const fake = vi.hoisted(() => ({
  history: [] as unknown,
  saved: [] as unknown[],
  canType: true,
  holdCompile: false,
  compiles: [] as { source: string; args: string[]; name: string; cancelled: boolean }[],
  programs: {} as Record<string, (stdin: string) => Behavior>,
  running: [] as { written: string; ended: boolean; killed: boolean; finish: () => void }[],
}));

vi.mock('./storage', () => ({
  LOCAL_KEYS: { history: 'history' },
  readLocal: () => fake.history,
  writeLocal: (_key: string, value: unknown) => fake.saved.push(structuredClone(value)),
}));

vi.mock('./compiler', () => ({
  compile: (source: string, args: string[], name: string) => {
    const job = { source, args, name, cancelled: false };
    fake.compiles.push(job);
    let cancel = () => {};
    const result = new Promise((resolve) => {
      const done = () => resolve(source.includes('broken')
        ? { ok: false, wasm: null, log: `${name}:1:1: error: expected ';'`, ms: 5, reason: null, cached: false }
        : { ok: true, wasm: new TextEncoder().encode(source), log: '', ms: 5, reason: null, cached: false });
      cancel = () => {
        job.cancelled = true;
        resolve({ ok: false, wasm: null, log: '', ms: 0, reason: 'cancelled', cached: false });
      };
      if (!fake.holdCompile) done();
      else fake.running.push({ written: '', ended: false, killed: false, finish: done });
    });
    return { result, cancel: () => cancel() };
  },
}));

vi.mock('./process', () => ({
  canTypeInput: () => fake.canType,
  spawn: (wasm: Uint8Array, opts: { stdin: Uint8Array | 'tty'; onOutput: (fd: 1 | 2, data: Uint8Array) => void }) => {
    const source = new TextDecoder().decode(wasm);
    const upper = (stdin: string): Behavior => ({ stdout: stdin.toUpperCase() });
    const program = Object.entries(fake.programs).find(([key]) => source.includes(key))?.[1] ?? upper;
    let settle: (info: ExitInfo) => void = () => {};
    const done = new Promise<ExitInfo>((resolve) => { settle = resolve; });
    const proc = { written: '', ended: false, killed: false, finish: () => {} };
    const finish = (stdin: string) => {
      const b = program(stdin);
      const encode = (text: string) => new TextEncoder().encode(text);
      if (b.stdout) opts.onOutput(1, encode(b.stdout));
      if (b.stderr) opts.onOutput(2, encode(b.stderr));
      settle({ exit: b.exit ?? 0, trap: b.trap ?? null, wallMs: b.wallMs ?? 12, memoryKb: b.memoryKb ?? 1536, killed: false, error: null });
    };
    proc.finish = () => finish(proc.written);
    if (opts.stdin === 'tty') fake.running.push(proc);
    else queueMicrotask(() => finish(new TextDecoder().decode(opts.stdin as Uint8Array)));
    return {
      write: (bytes: Uint8Array) => { proc.written += new TextDecoder().decode(bytes); },
      end: () => { proc.ended = true; proc.finish(); },
      kill: () => { proc.killed = true; settle({ exit: 0, trap: null, wallMs: 0, memoryKb: 0, killed: true, error: null }); },
      done,
    };
  },
}));

function terminal() {
  let rows: string[][] = [[]];
  let row = 0;
  let col = 0;
  return {
    clear: () => { rows = [[]]; row = 0; col = 0; },
    write(text: string) {
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '\x1b') {
          const m = /^\x1b\[(\d*)(?:;\d+)*([A-Za-z])/.exec(text.slice(i))!;
          i += m[0].length - 1;
          const n = Number(m[1] || 1);
          if (m[2] === 'C') col += n;
          else if (m[2] === 'A') row = Math.max(0, row - n);
          else if (m[2] === 'J') { rows[row].length = Math.min(rows[row].length, col); rows.length = row + 1; }
          else if (m[2] === 'K') rows[row].length = Math.min(rows[row].length, col);
        } else if (c === '\r') col = 0;
        else if (c === '\n') { row++; col = 0; rows[row] ??= []; }
        else if (c === '\b') col = Math.max(0, col - 1);
        else {
          while (rows[row].length < col) rows[row].push(' ');
          rows[row][col++] = c;
        }
      }
    },
    lines: () => rows.map((r) => r.join('').trimEnd()),
    cursor: () => col,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function open(files: Files = {}, source = 'int main() {}\n') {
  const screen = terminal();
  const state = { files: { ...files }, opened: [] as string[], source };
  const shell = new Shell({
    write: screen.write,
    cols: () => 500,
    clearScreen: screen.clear,
    source: () => state.source,
    std: () => 'c++23',
    memoryMb: () => 256,
    files: () => state.files,
    setFile: (name, text) => {
      if (text === null) delete state.files[name];
      else state.files[name] = text;
    },
    openFile: (name) => state.opened.push(name),
  });
  shell.start();
  const type = async (keys: string) => {
    shell.receive(keys);
    await settle();
  };
  const run = async (line: string) => {
    const before = screen.lines().length;
    await type(`${line}\r`);
    return screen.lines().slice(before);
  };
  return { shell, screen, state, type, run, line: () => screen.lines().at(-1)! };
}

beforeEach(() => {
  fake.history = [];
  fake.saved = [];
  fake.canType = true;
  fake.holdCompile = false;
  fake.compiles = [];
  fake.programs = {};
  fake.running = [];
});

describe('terminal shell', () => {
  it('starts with a hint at the prompt and runs echo', async () => {
    const t = await open();
    expect(t.screen.lines()).toEqual(['$ type help to see the commands']);
    expect(await t.run('echo hello   world')).toEqual(['hello world', '$']);
    expect(await t.run('echo -n no newline')).toEqual(['no newline', '$']);
  });

  it('writes, appends and reads files with >, >> and cat', async () => {
    const t = await open({ in1: '3\n' });
    await t.run('echo one > out');
    await t.run('echo two >> out');
    expect(t.state.files.out).toBe('one\ntwo\n');
    expect(await t.run('cat in1 out')).toEqual(['3', 'one', 'two', '$']);
    expect(await t.run('cat < in1')).toEqual(['3', '$']);
    expect(await t.run('cat main.cpp')).toEqual(['int main() {}', '$']);
    expect(await t.run('cat nope')).toEqual(['cat: nope: No such file or directory', '$']);
  });

  it('runs the command after && only when the last one worked, and the one after ; always', async () => {
    const t = await open();
    expect(await t.run('echo a && echo b')).toEqual(['a', 'b', '$']);
    expect(await t.run('cat nope && echo skipped; echo after')).toEqual(['cat: nope: No such file or directory', 'after', '$']);
    expect(await t.run('echo a |')).toEqual(['skeletal: pipes aren’t supported here; use < and > with files', '$']);
  });

  it('keeps the editor’s code and odd names safe from >', async () => {
    const t = await open();
    expect(await t.run('echo x > main.cpp')).toEqual(["skeletal: main.cpp is the editor's code and can't be written here", '$']);
    expect(await t.run('echo x > a.out < missing')).toEqual(['skeletal: missing: No such file or directory', '$']);
    expect(t.state.files).toEqual({});
  });

  it('removes files with rm, and says when there is nothing to remove', async () => {
    const t = await open({ in1: '1', in2: '2' });
    expect(await t.run('rm in1 ./in2')).toEqual(['$']);
    expect(t.state.files).toEqual({});
    expect(await t.run('rm nope')).toEqual(["rm: cannot remove 'nope': No such file or directory", '$']);
    expect(await t.run('rm -f nope && echo fine')).toEqual(['fine', '$']);
    expect(await t.run('rm main.cpp')).toEqual(["rm: main.cpp is the editor's code and can't be removed", '$']);
  });

  it('opens files in the editor with code, creating them when needed', async () => {
    const t = await open({ in1: '1' });
    await t.run('code in1 in2 main.cpp');
    expect(t.state.opened).toEqual(['in1', 'in2', 'main.cpp']);
    expect(t.state.files).toEqual({ in1: '1', in2: '' });
    expect(await t.run('code')).toEqual(['code: name a file to open, like code in1', '$']);
    await t.run('g++ main.cpp -o sol');
    expect(await t.run('code sol')).toEqual(['code: sol is a compiled program, not a text file', '$']);
  });

  it('compiles with g++, lists the program, and runs it on a file', async () => {
    fake.programs.solve = (stdin) => ({ stdout: `answer ${Number(stdin) * 2}\n` });
    const t = await open({ in1: '21\n' }, '#include <bits/stdc++.h>\nint main() { solve(); }\n');
    expect(await t.run('g++ main.cpp -o main -O2 -Wall')).toEqual(['$']);
    expect(fake.compiles).toMatchObject([{ source: t.state.source, name: 'main.cpp' }]);
    expect(fake.compiles[0].args).toContain('-O2');
    expect(await t.run('ls')).toEqual(['in1  main  main.cpp', '$']);
    expect(await t.run('./main < in1')).toEqual(['answer 42', '$']);
    expect(await t.run('main < in1 > out1')).toEqual(['$']);
    expect(t.state.files.out1).toBe('answer 42\n');
    expect(await t.run('ls > list')).toEqual(['$']);
    expect(t.state.files.list).toBe('in1\nlist\nmain\nmain.cpp\nout1\n');
  });

  it('shows compiler errors and makes no program when the build fails', async () => {
    const t = await open({}, 'broken');
    expect(await t.run('g++ main.cpp -o main && echo built')).toEqual(["main.cpp:1:1: error: expected ';'", '$']);
    expect(await t.run('./main')).toEqual(['skeletal: ./main: No such file or directory', '$']);
    expect(await t.run('g++ nope.cpp')).toHaveLength(2);
    expect(fake.compiles).toHaveLength(1);
  });

  it('feeds typed lines to a running program and ends its input with Ctrl+D', async () => {
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main\r');
    await t.type('hello\r');
    await t.type('wor');
    await t.type('\x7f');
    await t.type('ld\x04');
    expect(fake.running[0]).toMatchObject({ written: 'hello\nwold\n', ended: true });
    expect(t.screen.lines().slice(-6)).toEqual(['$ ./main', 'hello', 'wold', 'HELLO', 'WOLD', '$']);
  });

  it('stops a running program with Ctrl+C and skips the rest of the line', async () => {
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main; echo never\r');
    await t.type('\x03');
    expect(fake.running[0].killed).toBe(true);
    expect(t.screen.lines().slice(-3)).toEqual(['$ ./main; echo never', '^C', '$']);
  });

  it('asks for the whole input first where typing to a running program is not possible', async () => {
    fake.canType = false;
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main\r');
    await t.type('abc\r\x04');
    expect(t.screen.lines().slice(-4)).toEqual(['type the input, then press Ctrl+D to run', 'abc', 'ABC', '$']);
  });

  it('reports crashes and exit codes, and stops an && chain after them', async () => {
    fake.programs.segv = () => ({ trap: { kind: 'SIGSEGV', message: '' } });
    fake.programs.three = () => ({ stdout: 'partial', exit: 3 });
    const t = await open({ in1: '' }, 'segv');
    await t.run('g++ main.cpp -o crash');
    expect(await t.run('./crash < in1 && echo no')).toEqual(['Segmentation fault (out-of-bounds memory access)', '$']);
    t.state.source = 'three';
    await t.run('g++ main.cpp -o three');
    expect(await t.run('./three < in1 && echo no')).toEqual(['partial', 'exit code 3', '$']);
  });

  it('says how long a program took and how much memory it used', async () => {
    fake.programs.slow = () => ({ wallMs: 1234, memoryKb: 3 * 1024 });
    const t = await open({ in1: '' });
    await t.run('g++ main.cpp -o main');
    expect(await t.run('time ./main < in1')).toEqual(['real 12 ms · memory 1.5 MB', '$']);
    t.state.source = 'slow';
    await t.run('g++ main.cpp -o main');
    expect(await t.run('time ./main < in1')).toEqual(['real 1.23 s · memory 3.0 MB', '$']);
  });

  it('explains commands it doesn’t know', async () => {
    const t = await open({ in1: '1' });
    expect(await t.run('python3')).toEqual(['python3: command not found (type help to see the commands)', '$']);
    expect(await t.run('./in1')).toEqual(['skeletal: ./in1: Permission denied', '$']);
    expect(await t.run('./nope')).toEqual(['skeletal: ./nope: No such file or directory', '$']);
    await t.run('g++ main.cpp -o a');
    await t.run('g++ main.cpp -o b');
    expect(await t.run('sol')).toEqual(['sol: command not found (your compiled programs are ./a, ./b)', '$']);
  });

  it('remembers commands, walks them with the arrow keys and keeps them for next time', async () => {
    fake.history = ['echo saved', 42];
    const t = await open();
    await t.run('echo 1');
    await t.run('echo 1');
    await t.run('   ');
    await t.run('echo 2');
    expect(fake.saved.at(-1)).toEqual(['echo saved', 'echo 1', 'echo 2']);
    await t.type('draft');
    await t.type('\x1b[A');
    expect(t.line()).toBe('$ echo 2');
    await t.type('\x1b[A\x1b[A');
    expect(t.line()).toBe('$ echo saved');
    await t.type('\x1b[A');
    expect(t.line()).toBe('$ echo saved');
    await t.type('\x1b[B\x1b[B\x1b[B');
    expect(t.line()).toBe('$ draft');
  });

  it('edits the line with the usual keys', async () => {
    const t = await open();
    await t.type('echo abc');
    await t.type('\x1b[D\x7f');
    expect([t.line(), t.screen.cursor()]).toEqual(['$ echo ac', 8]);
    await t.type('\x01X');
    expect(t.line()).toBe('$ Xecho ac');
    await t.type('\x05 def\x17');
    expect(t.line()).toBe('$ Xecho ac');
    await t.type('\x01\x0b');
    expect(t.line()).toBe('$ type help to see the commands');
    await t.type('one two\x15');
    expect(t.line()).toBe('$ type help to see the commands');
    expect(await t.run('echo ok')).toEqual(['ok', '$']);
  });

  it('understands Home, End, Delete and word keys, several to a keystroke', async () => {
    const t = await open();
    await t.type('one two three');
    await t.type('\x1bOH\x1b[3~');
    expect([t.line(), t.screen.cursor()]).toEqual(['$ ne two three', 2]);
    await t.type('\x1bOF\x1bb\x1bb');
    expect(t.screen.cursor()).toBe(5);
    await t.type('\x1bf');
    expect(t.screen.cursor()).toBe(8);
    await t.type('\x1b[1;5C\x0b');
    expect([t.line(), t.screen.cursor()]).toEqual(['$ ne two three', 14]);
    await t.type('\x1b[H\x1b[C\x04');
    expect(t.line()).toBe('$ n two three');
  });

  it('turns down a paste too long for a command, and new files past the limit', async () => {
    const t = await open(Object.fromEntries(Array.from({ length: LIMITS.maxFiles }, (_, i) => [`f${i}`, ''])));
    await t.type('echo ');
    await t.type('x'.repeat(LIMITS.commandChars));
    expect(t.screen.lines().slice(-2)).toEqual([
      '[that paste is 16 KB, too long for a command (16 KB at most), so it was left out; for a big input, paste it into a file tab, then run ./main < in1]',
      '$ echo',
    ]);
    await t.type('\x15');
    expect(await t.run('echo x > extra')).toEqual([`skeletal: extra: too many files (at most ${LIMITS.maxFiles}); rm some first`, '$']);
    expect(await t.run('echo x > f0 && cat f0')).toEqual(['x', '$']);
  });

  it('stops a compile with Ctrl+C, and keeps a half-typed line when a program ends by itself', async () => {
    fake.holdCompile = true;
    const t = await open();
    await t.type('g++ main.cpp -o main\r');
    await t.type('ignored\x03');
    expect(fake.compiles[0].cancelled).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    fake.holdCompile = false;
    await t.run('g++ main.cpp -o main');
    await t.type('./main\r');
    await t.type('half');
    fake.running.at(-1)!.finish();
    await settle();
    expect(t.line()).toBe('$ half');
  });

  it('completes commands, files and programs with Tab, and lists the choices when there are several', async () => {
    const t = await open({ in1: '', in2: '' });
    await t.type('ec\t');
    expect(t.line()).toBe('$ echo');
    await t.type('\x15cat i\t');
    expect(t.line()).toBe('$ cat in');
    await t.type('\t');
    expect(t.screen.lines().slice(-2)).toEqual(['in1  in2', '$ cat in']);
    await t.type('\x15');
    await t.run('g++ main.cpp -o main');
    await t.type('./m\t');
    expect(t.line()).toBe('$ ./main');
  });

  it('keeps keys typed while a command runs and uses them when it finishes', async () => {
    fake.holdCompile = true;
    const t = await open();
    await t.type('g++ main.cpp -o main\r');
    await t.type('echo queued\r');
    expect(t.screen.lines().at(-1)).not.toContain('queued');
    fake.running[0].finish();
    await settle();
    await settle();
    expect(t.screen.lines().slice(-2)).toEqual(['queued', '$']);
  });

  it('stops a compile or a program when told to, and forgets programs for a new problem', async () => {
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main\r');
    t.shell.stop();
    await settle();
    expect(fake.running[0].killed).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    fake.holdCompile = true;
    await t.type('g++ main.cpp -o other\r');
    t.shell.newProblem();
    await settle();
    expect(fake.compiles.at(-1)!.cancelled).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    expect(await t.run('./main')).toEqual(['skeletal: ./main: No such file or directory', '$']);
  });

  it('cuts very long output off in the terminal but not in a file', async () => {
    const big = 'x'.repeat(LIMITS.terminalChars + 10);
    const t = await open({ big });
    const shown = await t.run('cat big');
    expect(shown[0]).toHaveLength(LIMITS.terminalChars);
    expect(shown[1]).toBe(`[output cut off after ${LIMITS.terminalChars / MB} MB in the terminal; use > FILE to keep all of it]`);
    await t.run('cat big > copy');
    expect(t.state.files.copy).toBe(big);
  });
});
