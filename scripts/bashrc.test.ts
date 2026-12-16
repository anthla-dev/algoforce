import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BASHRC, LIST, SIZE, bashrc, fileList, sizeLine, versioned } from '../src/core/linux';

describe('the bash startup script', () => {
  const roots: string[] = [];
  afterEach(() => {
    for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
  });

  function machine() {
    const root = mkdtempSync(join(tmpdir(), 'skeletal-linux-'));
    roots.push(root);
    const mount = join(root, 'mnt');
    const home = join(root, 'home');
    mkdirSync(mount);
    mkdirSync(home);
    writeFileSync(join(mount, BASHRC), bashrc(mount));
    const versions = new Map<string, number>();
    const put = (name: string, text: string) => {
      const version = (versions.get(name) ?? 0) + 1;
      versions.set(name, version);
      writeFileSync(join(mount, versioned(name, version)), text);
      return versioned(name, version);
    };
    const publish = (files: [string, string][]) => put(LIST, fileList(files.map(([name, text]) => put(name, text))));
    const bash = (input: string, path = process.env.PATH) => spawnSync('bash', ['--rcfile', join(mount, BASHRC), '-i'], {
      input,
      encoding: 'utf8',
      env: { HOME: home, PATH: path, TERM: 'dumb' },
    });
    return { root, mount, home, dir: join(home, 'skeletal'), put, publish, bash };
  }

  it('links the editor files into ~/skeletal and starts there', () => {
    const m = machine();
    m.publish([['main.cpp', 'int main() {}\n'], ['in1', '1 2\n'], ['-rf', 'dash'], ['.bashrc', 'not run'], ['a+b.txt', 'plus']]);
    const r = m.bash('pwd\ncat main.cpp in1 ./-rf ./.bashrc a+b.txt\nexit\n');
    expect(r.stdout).toBe(`${m.dir}\nint main() {}\n1 2\ndashnot runplus`);
    for (const name of ['main.cpp', 'in1', '-rf', '.bashrc', 'a+b.txt']) expect(readlinkSync(join(m.dir, name))).toBe(join(m.mount, versioned(name, 1)));
  });

  it('follows the editor: removes links to deleted files and adds new ones, leaving the user’s own files and links alone', () => {
    const m = machine();
    m.publish([['main.cpp', 'a'], ['in1', 'b'], ['in2', 'c']]);
    m.bash('exit\n');
    writeFileSync(join(m.dir, 'notes.txt'), 'mine');
    symlinkSync('/etc/hostname', join(m.dir, 'host'));
    symlinkSync(join(m.mount, versioned('in2', 1)), join(m.dir, 'copy-of-in2'));
    m.publish([['main.cpp', 'a'], ['in2', 'c'], ['in3', 'd']]);
    const r = m.bash('ls -A1\nexit\n');
    expect(r.stdout.split('\n').filter(Boolean).sort()).toEqual(['host', 'in2', 'in3', 'main.cpp', 'notes.txt']);
    expect(existsSync(join(m.dir, 'in1'))).toBe(false);
    expect(lstatSync(join(m.dir, 'host')).isSymbolicLink()).toBe(true);
  });

  it('keeps a file the user made under the same name as an editor file', () => {
    const m = machine();
    mkdirSync(m.dir);
    writeFileSync(join(m.dir, 'in1'), 'my own');
    m.publish([['main.cpp', 'a'], ['in1', 'editor']]);
    expect(m.bash('cat in1\nexit\n').stdout).toBe('my own');
  });

  it('skips a name with a slash even if one got into the list', () => {
    const m = machine();
    m.put(LIST, 'main.cpp@1\n../../outside@1\nin1@../../outside\n');
    m.put('main.cpp', 'a');
    m.bash('exit\n');
    expect(existsSync(join(m.home, 'outside'))).toBe(false);
    expect(existsSync(join(m.dir, 'main.cpp'))).toBe(true);
    expect(existsSync(join(m.dir, 'in1'))).toBe(false);
  });

  it('points each link at the newest version, however many came since bash last looked', () => {
    const m = machine();
    for (let i = 1; i <= 6; i++) m.publish([['main.cpp', `v${i}`], ['in1', 'same']]);
    expect(m.bash('cat main.cpp\nexit\n').stdout).toBe('v6');
    expect(readlinkSync(join(m.dir, 'main.cpp'))).toBe(join(m.mount, versioned('main.cpp', 6)));
    for (let i = 7; i <= 40; i++) m.publish([['main.cpp', `v${i}`], ['in1', 'same']]);
    expect(m.bash('cat main.cpp\nexit\n').stdout).toBe('v40');
    expect(readlinkSync(join(m.dir, 'in1'))).toBe(join(m.mount, versioned('in1', 40)));
  });

  it('moves a link to the editor’s newest text before each command, without waiting for a prompt', () => {
    const m = machine();
    m.publish([['main.cpp', 'a'], ['in1', 'b']]);
    const next = (name: string, text: string) => `printf '${text}' > '${join(m.mount, name)}'`;
    const r = m.bash([
      'cat main.cpp',
      `${next('main.cpp@2', 'c')}; ${next('@list@2', 'main.cpp@2\\nin1@1\\n')}; cat main.cpp in1`,
      'exit',
      '',
    ].join('\n'));
    expect(r.stdout).toBe('acb');
  });

  it('moves links made before files had versions over to the newest version', () => {
    const m = machine();
    mkdirSync(m.dir);
    symlinkSync(join(m.mount, 'main.cpp'), join(m.dir, 'main.cpp'));
    m.publish([['main.cpp', 'new']]);
    expect(m.bash('cat main.cpp\nexit\n').stdout).toBe('new');
    expect(readlinkSync(join(m.dir, 'main.cpp'))).toBe(join(m.mount, versioned('main.cpp', 1)));
  });

  it('leaves $_ as the last argument of the command before', () => {
    const m = machine();
    m.publish([['main.cpp', '']]);
    expect(m.bash('true one two\necho "$_"\nexit\n').stdout).toBe('two\n');
  });

  it('passes the terminal’s size to stty before a prompt, only when it has changed', () => {
    const m = machine();
    m.publish([['main.cpp', '']]);
    m.put(SIZE, sizeLine(100, 30));
    const size = join(m.mount, versioned(SIZE, 2));
    const bin = join(m.root, 'bin');
    const calls = join(m.root, 'stty-calls');
    mkdirSync(bin);
    writeFileSync(join(bin, 'stty'), `#!/bin/sh\necho "$*" >> '${calls}'\n`, { mode: 0o755 });
    m.bash(`true\ntrue\nprintf '120 40\\n' > '${size}'\ntrue\nexit\n`, `${bin}:${process.env.PATH}`);
    expect(readFileSync(calls, 'utf8')).toBe('cols 100 rows 30\ncols 120 rows 40\n');
  });
});
