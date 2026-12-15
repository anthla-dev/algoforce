import { describe, expect, it } from 'vitest';
import { LIMITS } from './limits';
import { defaultPrefs, defaultTemplate, normalizePrefs, samePrefs, startPosition, startingCode } from './prefs';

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

  it('puts the cursor at the end of the first line that is only indentation, even the first or a single space', () => {
    expect(startPosition('  \nint main() {}\n')).toEqual({ line: 1, column: 3 });
    expect(startPosition('a\n \nb\n')).toEqual({ line: 2, column: 2 });
  });

  it('starts new problems from the custom template, or the default for the tab size', () => {
    const prefs = defaultPrefs(14);
    expect(startingCode(prefs)).toBe(defaultTemplate(4));
    expect(startingCode({ ...prefs, tabSize: 2 })).toBe(defaultTemplate(2));
    expect(startingCode({ ...prefs, template: '' })).toBe('');
    expect(startingCode({ ...prefs, template: 'int main() {}\n' })).toBe('int main() {}\n');
  });
});

describe('editor settings', () => {
  const defaults = defaultPrefs(12);

  it('start as VS Code does', () => {
    expect(defaults).toEqual({ autocomplete: true, autoClose: true, minimap: true, fontSize: 12, tabSize: 4, template: null });
  });

  it('keep valid saved values and repair the rest', () => {
    const saved = { autocomplete: false, autoClose: false, minimap: false, fontSize: 18, tabSize: 2, template: 'x' };
    expect(normalizePrefs(saved, defaults)).toEqual(saved);
    for (const junk of [undefined, null, 'text', 7, [], {}]) expect(normalizePrefs(junk, defaults)).toEqual(defaults);
    expect(normalizePrefs({ autocomplete: 'no', autoClose: 0, minimap: 'off', fontSize: 'big', tabSize: 3, template: 5 }, defaults)).toEqual(defaults);
    expect(normalizePrefs({ minimap: false }, defaults)).toEqual({ ...defaults, minimap: false });
    expect(normalizePrefs({ tabSize: 4 }, { ...defaults, tabSize: 2 }).tabSize).toBe(2);
  });

  it('keep the font size between 10 and 24 whole pixels', () => {
    const font = (fontSize: unknown) => normalizePrefs({ fontSize }, defaults).fontSize;
    expect([10, 24, '16'].map(font)).toEqual([10, 24, 16]);
    expect([9, 25, 14.5, Number.NaN, Infinity].map(font)).toEqual([12, 12, 12, 12, 12]);
  });

  it('drop a saved template that is too long', () => {
    expect(normalizePrefs({ template: 'a'.repeat(LIMITS.templateChars) }, defaults).template).toHaveLength(LIMITS.templateChars);
    expect(normalizePrefs({ template: 'a'.repeat(LIMITS.templateChars + 1) }, defaults).template).toBeNull();
  });

  it('tell whether anything differs from the defaults', () => {
    expect(samePrefs(defaults, { ...defaults })).toBe(true);
    for (const patch of [{ autocomplete: false }, { autoClose: false }, { minimap: false }, { fontSize: 13 }, { tabSize: 2 as const }, { template: '' }]) {
      expect(samePrefs(defaults, { ...defaults, ...patch })).toBe(false);
    }
  });
});
