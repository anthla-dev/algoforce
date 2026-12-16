import { describe, expect, it } from 'vitest';
import { isFileName } from './files';
import { BASHRC, BASH_ARGS, CHEERPX_URL, ENV, LINUX_HOSTS, LIST, MOUNT, SIZE, editorFiles, fileList, sizeLine, versioned } from './linux';

describe('the files Linux gets', () => {
  it('are main.cpp first, then the editor files with valid names, never a control file', () => {
    const files = { in1: '1 2\n', '.bashrc': 'echo hi', 'a+b.txt': 'x', '../escape': 'no', 'a/b': 'no', '@list': 'no', 'main.cpp': 'dup' };
    expect(editorFiles('int main() {}', files)).toEqual([['main.cpp', 'int main() {}'], ['in1', '1 2\n'], ['.bashrc', 'echo hi'], ['a+b.txt', 'x']]);
    expect(fileList([versioned('main.cpp', 3), versioned('in1', 1)])).toBe('main.cpp@3\nin1@1\n');
    expect(isFileName(versioned('in1', 2))).toBe(false);
    for (const control of [BASHRC, LIST, SIZE]) expect(control.startsWith('@')).toBe(true);
    expect(sizeLine(120.7, 30)).toBe('120 30\n');
  });

  it('come from one pinned engine and one disk host, with bash run as an ordinary user', () => {
    expect(CHEERPX_URL).toBe('https://cxrtnc.leaningtech.com/1.5.4/cx.esm.js');
    expect(LINUX_HOSTS).toEqual(['https://cxrtnc.leaningtech.com', 'https://disks.webvm.io', 'wss://disks.webvm.io']);
    expect(BASH_ARGS).toEqual(['--rcfile', `${MOUNT}/${BASHRC}`, '-i']);
    expect(ENV).toContain('HOME=/home/user');
    expect(ENV.some((e) => e.startsWith('LD_') || e.startsWith('BASH_ENV'))).toBe(false);
  });
});
