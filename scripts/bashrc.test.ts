import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BASHRC, LIST, SIZE, bashrc, fileList, sizeLine } from '../src/core/linux';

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
    const publish = (files: [string, string][]) => {
      for (const [name, text] of files) writeFileSync(join(mount, name), text);
      writeFileSync(join(mount, LIST), fileList(files));
    };
    const bash = (input: string) => spawnSync('bash', ['--rcfile', join(mount, BASHRC), '-i'], {
      input,
      encoding: 'utf8',
      env: { HOME: home, PATH: process.env.PATH, TERM: 'dumb' },
    });
    return { mount, home, dir: join(home, 'skeletal'), publish, bash };
  }

  it('links the editor files into ~/skeletal and starts there', () => {
    const m = machine();
    m.publish([['main.cpp', 'int main() {}\n'], ['in1', '1 2\n'], ['-rf', 'dash'], ['.bashrc', 'not run'], ['a+b.txt', 'plus']]);
    const r = m.bash('pwd\ncat main.cpp in1 ./-rf ./.bashrc a+b.txt\nexit\n');
    expect(r.stdout).toBe(`${m.dir}\nint main() {}\n1 2\ndashnot runplus`);
    for (const name of ['main.cpp', 'in1', '-rf', '.bashrc', 'a+b.txt']) expect(readlinkSync(join(m.dir, name))).toBe(join(m.mount, name));
  });

  it('follows the editor: removes links to deleted files and adds new ones, leaving the user’s own files and links alone', () => {
    const m = machine();
    m.publish([['main.cpp', 'a'], ['in1', 'b'], ['in2', 'c']]);
    m.bash('exit\n');
    writeFileSync(join(m.dir, 'notes.txt'), 'mine');
    symlinkSync('/etc/hostname', join(m.dir, 'host'));
    symlinkSync(join(m.mount, 'in2'), join(m.dir, 'copy-of-in2'));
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
    writeFileSync(join(m.mount, LIST), 'main.cpp\n../../outside\n');
    writeFileSync(join(m.mount, 'main.cpp'), 'a');
    m.bash('exit\n');
    expect(existsSync(join(m.home, 'outside'))).toBe(false);
    expect(existsSync(join(m.dir, 'main.cpp'))).toBe(true);
  });

  it('gives the terminal’s size to the tty before each prompt', () => {
    const m = machine();
    m.publish([['main.cpp', '']]);
    writeFileSync(join(m.mount, SIZE), sizeLine(100, 30));
    const r = spawnSync('script', ['-qec', `bash --rcfile ${join(m.mount, BASHRC)} -i`, '/dev/null'], {
      input: 'stty size\nexit\n',
      encoding: 'utf8',
      env: { HOME: m.home, PATH: process.env.PATH, TERM: 'dumb' },
    });
    expect(r.stdout).toMatch(/\b30 100\r?\n/);
  });
});
