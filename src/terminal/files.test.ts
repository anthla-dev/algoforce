import { describe, expect, it } from 'vitest';
import { manifest, problemFiles, sizeFile } from './files';

describe('problemFiles', () => {
  it('names the code and each case by position', () => {
    const files = problemFiles({
      source: 'int main() {}\n',
      tests: [
        { id: 'x', input: '1 2', expected: '3\n' },
        { id: 'y', input: '4\r\n5\r\n', expected: '' },
        { id: 'z', input: '', expected: null },
      ],
    });
    expect(files).toEqual([
      ['main.cpp', 'int main() {}\n'],
      ['1.in', '1 2\n'],
      ['1.ans', '3\n'],
      ['2.in', '4\n5\n'],
      ['3.in', ''],
    ]);
    expect(manifest(files)).toBe('main.cpp\n1.in\n1.ans\n2.in\n3.in\n');
  });

  it('writes the terminal size as columns and rows', () => {
    expect(sizeFile(120, 30)).toBe('120 30\n');
  });
});
