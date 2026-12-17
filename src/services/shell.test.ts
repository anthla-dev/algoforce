import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answer } from '../core/explorer';
import type { Files } from '../core/files';
import { LIMITS, MB } from '../core/limits';
import { Shell } from './shell';

interface Request {
  source: string;
  files: { filename: string; contents: string }[];
  options: {
    userArguments: string;
    compilerOptions: { executorRequest: boolean };
    filters: Record<string, boolean>;
    executeParameters?: { stdin: string };
  };
}

const fake = vi.hoisted(() => ({
  history: [] as unknown,
  saved: [] as unknown[],
  hold: false,
  error: null as string | null,
  requests: [] as { body: Request; name: string; cancelled: boolean }[],
  waiting: [] as (() => void)[],
  programs: {} as Record<string, (stdin: string) => Partial<Answer>>,
}));

const answer = (a: Partial<Answer>): Answer => ({
  code: 0, stdout: '', stderr: '', timedOut: false, truncated: false, ran: false, ms: null, build: null, ...a,
});

function reply(body: Request, name: string): Answer {
  if (!body.options.compilerOptions.executorRequest) {
    return body.source.includes('broken') ? answer({ code: 1, stderr: `${name}:1:1: error: expected ';'\n` }) : answer({});
  }
  const stdin = body.options.executeParameters!.stdin;
  const program = Object.entries(fake.programs).find(([key]) => body.source.includes(key))?.[1];
  return answer({ ran: true, ms: 12, build: answer({}), ...(program ? program(stdin) : { stdout: stdin.toUpperCase() }) });
}

vi.mock('./storage', () => ({
  LOCAL_KEYS: { history: 'history' },
  readLocal: () => fake.history,
  writeLocal: (_key: string, value: unknown) => fake.saved.push(structuredClone(value)),
}));

vi.mock('./explorer', () => ({
  CANCELLED: 'cancelled',
  send: (body: Request, name: string) => {
    const job = { body: structuredClone(body), name, cancelled: false };
    fake.requests.push(job);
    let cancel = () => {};
    const result = new Promise((resolve) => {
      const done = () => resolve(fake.error ? { error: fake.error } : reply(body, name));
      cancel = () => {
        job.cancelled = true;
        resolve({ error: 'cancelled' });
      };
      if (fake.hold) fake.waiting.push(done);
      else queueMicrotask(done);
    });
    return { result, cancel: () => cancel() };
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

const finishAll = async () => {
  for (const done of fake.waiting.splice(0)) done();
  await settle();
  await settle();
};

beforeEach(() => {
  fake.history = [];
  fake.saved = [];
  fake.hold = false;
  fake.error = null;
  fake.requests = [];
  fake.waiting = [];
  fake.programs = {};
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
  it('cuts very long output off in the terminal but not in a file', async () => {
    const big = 'x'.repeat(LIMITS.terminalChars + 10);
    const t = await open({ big });
    const shown = await t.run('cat big');
    expect(shown[0]).toHaveLength(LIMITS.terminalChars);
    expect(shown[1]).toBe(`[output cut off after ${LIMITS.terminalChars / MB} MB in the terminal; use > FILE to keep all of it]`);
    await t.run('cat big > copy');
    expect(t.state.files.copy).toBe(big);
  });
  it('compiles with g++ on Compiler Explorer, lists the program, and runs it on a file', async () => {
    fake.programs.solve = (stdin) => ({ stdout: `answer ${Number(stdin) * 2}\n` });
    const t = await open({ in1: '21\n' }, '#include <bits/stdc++.h>\nint main() { solve(); }\n');
    expect(await t.run('g++ main.cpp -o main -O2 -Wall "-DNAME=a b"')).toEqual(['$']);
    expect(fake.requests).toMatchObject([{ name: 'main.cpp', body: {
      source: t.state.source,
      files: [],
      options: { userArguments: "-O2 -Wall '-DNAME=a b'", compilerOptions: { executorRequest: false }, filters: { binary: true, execute: false } },
    } }]);
    expect(await t.run('ls')).toEqual(['in1  main  main.cpp', '$']);
    expect(await t.run('./main < in1')).toEqual(['answer 42', '$']);
    expect(fake.requests[1].body.options).toMatchObject({ compilerOptions: { executorRequest: true }, executeParameters: { stdin: '21\n' } });
    expect(await t.run('main < in1 > out1')).toEqual(['$']);
    expect(t.state.files.out1).toBe('answer 42\n');
    expect(await t.run('ls > list')).toEqual(['$']);
    expect(t.state.files.list).toBe('in1\nlist\nmain\nmain.cpp\nout1\n');
  });

  it('says where the code goes while it waits, then clears that line', async () => {
    fake.hold = true;
    const t = await open({ in1: '1' });
    await t.type('g++ main.cpp -o main\r');
    expect(t.line()).toBe('compiling main.cpp on godbolt.org…');
    await finishAll();
    expect(t.screen.lines().slice(-2)).toEqual(['$ g++ main.cpp -o main', '$']);
    await t.type('./main < in1\r');
    expect(t.line()).toBe('running on godbolt.org…');
    await finishAll();
    expect(t.screen.lines().slice(-2)).toEqual(['1', '$']);
  });

  it('runs the code as it was when compiled, and sends only the files it includes', async () => {
    const t = await open({ 'lib.h': '#include "deep.h"\n', 'deep.h': 'int x;\n', 'other.h': '', in1: 'big input' }, '#include "lib.h"\nint main() {}\n');
    await t.run('g++ main.cpp -o main');
    t.state.source = 'changed';
    await t.run('./main < in1');
    expect(fake.requests[1].body.source).toBe('#include "lib.h"\nint main() {}\n');
    expect(fake.requests[1].body.files).toEqual([{ filename: 'lib.h', contents: '#include "deep.h"\n' }, { filename: 'deep.h', contents: 'int x;\n' }]);
  });

  it('shows compiler errors and makes no program when the build fails', async () => {
    const t = await open({}, 'broken');
    expect(await t.run('g++ main.cpp -o main && echo built')).toEqual(["main.cpp:1:1: error: expected ';'", '$']);
    expect(await t.run('./main')).toEqual(['skeletal: ./main: No such file or directory', '$']);
    expect(await t.run('g++ nope.cpp')).toHaveLength(2);
    expect(fake.requests).toHaveLength(1);
  });

  it('says so when Compiler Explorer can’t be reached, and makes no program', async () => {
    fake.error = "couldn't reach Compiler Explorer (godbolt.org); check your connection. Run works without it.";
    const t = await open();
    expect(await t.run('g++ main.cpp -o main && echo built')).toEqual([
      "skeletal: couldn't reach Compiler Explorer (godbolt.org); check your connection. Run works without it.", '$',
    ]);
    expect(await t.run('ls')).toEqual(['main.cpp', '$']);
  });

  it('collects typed lines and sends them as the input when Ctrl+D is pressed', async () => {
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main\r');
    await t.type('hello\r');
    await t.type('wor');
    await t.type('\x7f');
    await t.type('ld\x04');
    expect(fake.requests[1].body.options.executeParameters!.stdin).toBe('hello\nwold\n');
    expect(t.screen.lines().slice(-7)).toEqual(['$ ./main', 'type the input, then press Ctrl+D to run', 'hello', 'wold', 'HELLO', 'WOLD', '$']);
  });

  it('stops waiting for input with Ctrl+C and skips the rest of the line', async () => {
    const t = await open();
    await t.run('g++ main.cpp -o main');
    await t.type('./main; echo never\r');
    await t.type('\x03');
    expect(fake.requests).toHaveLength(1);
    expect(t.screen.lines().slice(-3)).toEqual(['type the input, then press Ctrl+D to run', '^C', '$']);
  });

  it('reports crashes, time-outs and exit codes, and stops an && chain after them', async () => {
    fake.programs.segv = () => ({ code: 139 });
    fake.programs.three = () => ({ stdout: 'partial', code: 3 });
    fake.programs.asan = () => ({ stdout: 'before\n', stderr: '==1==ERROR: AddressSanitizer: heap-buffer-overflow\n', code: 1 });
    fake.programs.slow = () => ({ code: -1, timedOut: true, stderr: '\nKilled - execution timed out after 20s: the program was still running\n' });
    const t = await open({ in1: '' }, 'segv');
    await t.run('g++ main.cpp -o crash');
    expect(await t.run('./crash < in1 && echo no')).toEqual(['Segmentation fault', '$']);
    t.state.source = 'three';
    await t.run('g++ main.cpp -o three');
    expect(await t.run('./three < in1 && echo no')).toEqual(['partial', 'exit code 3', '$']);
    t.state.source = 'asan';
    await t.run('g++ main.cpp -o asan -fsanitize=address');
    expect(await t.run('./asan < in1 && echo no')).toEqual(['before', '==1==ERROR: AddressSanitizer: heap-buffer-overflow', 'exit code 1', '$']);
    fake.programs.loud = () => ({ stdout: '1 2 3\n', code: -1, truncated: true });
    t.state.source = 'loud';
    await t.run('g++ main.cpp -o loud');
    expect(await t.run('./loud < in1 > out1 && echo no')).toEqual(["[godbolt.org keeps only 1 MB of a program's output, so it stopped the program there]", '$']);
    expect(t.state.files.out1).toBe('1 2 3\n');
    t.state.source = 'slow';
    await t.run('g++ main.cpp -o slow');
    expect(await t.run('./slow < in1 && echo no')).toEqual(['', 'Killed - execution timed out after 20s: the program was still running', '$']);
  });

  it('shows why a program couldn’t run when Compiler Explorer didn’t run it', async () => {
    fake.programs.gone = () => ({ ran: false, code: -1, stderr: 'Build failed\n', build: answer({ code: 1, stderr: 'main.cpp: compilation timed out\n' }) });
    const t = await open({ in1: '' }, 'gone');
    await t.run('g++ main.cpp -o main');
    expect(await t.run('./main < in1 && echo no')).toEqual(['main.cpp: compilation timed out', 'Build failed', '$']);
  });

  it('says how long a program took on Compiler Explorer', async () => {
    fake.programs.slow = () => ({ ms: 1234 });
    const t = await open({ in1: '' });
    await t.run('g++ main.cpp -o main');
    expect(await t.run('time ./main < in1')).toEqual(['real 12 ms', '$']);
    t.state.source = 'slow';
    await t.run('g++ main.cpp -o main');
    expect(await t.run('time ./main < in1')).toEqual(['real 1.23 s', '$']);
  });

  it('stops a compile or a run with Ctrl+C, and keeps a half-typed line for after it', async () => {
    fake.hold = true;
    const t = await open({ in1: '' });
    await t.type('g++ main.cpp -o main\r');
    await t.type('ignored\x03');
    expect(fake.requests[0].cancelled).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    fake.hold = false;
    await t.run('g++ main.cpp -o main');
    fake.hold = true;
    await t.type('./main < in1\r');
    await t.type('half');
    await finishAll();
    expect(t.line()).toBe('$ half');
  });

  it('keeps keys typed while a command runs and uses them when it finishes', async () => {
    fake.hold = true;
    const t = await open();
    await t.type('g++ main.cpp -o main\r');
    await t.type('echo queued\r');
    expect(t.screen.lines().at(-1)).not.toContain('queued');
    await finishAll();
    expect(t.screen.lines().slice(-2)).toEqual(['queued', '$']);
  });

  it('stops a compile or a run when told to, and forgets programs for a new problem', async () => {
    const t = await open({ in1: '' });
    await t.run('g++ main.cpp -o main');
    fake.hold = true;
    await t.type('./main < in1\r');
    t.shell.stop();
    await settle();
    expect(fake.requests[1].cancelled).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    await t.type('g++ main.cpp -o other\r');
    t.shell.newProblem();
    await settle();
    expect(fake.requests.at(-1)!.cancelled).toBe(true);
    expect(t.screen.lines().slice(-2)).toEqual(['^C', '$']);
    fake.hold = false;
    expect(await t.run('./main')).toEqual(['skeletal: ./main: No such file or directory', '$']);
  });

});
