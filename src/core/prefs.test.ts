import { describe, expect, it } from 'vitest';
import { defaultTemplate, startPosition } from './prefs';

describe('starting template', () => {
  it('indents the blank line inside main to match the code around it', () => {
    for (const tab of [2, 4] as const) {
      const lines = defaultTemplate(tab).split('\n');
      const blank = lines.findIndex((l, i) => i > 0 && l.trim() === '' && lines[i - 1].startsWith(' '));
      expect(lines[blank]).toBe(' '.repeat(tab));
      expect(startPosition(defaultTemplate(tab))).toEqual({ line: blank + 1, column: tab + 1 });
    }
  });

  it('has no start position when no line is only indentation', () => {
    expect(startPosition('int main() {\n\n}\n')).toBeNull();
  });
});
