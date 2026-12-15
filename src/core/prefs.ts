import { LIMITS } from './limits';

type TabSize = 2 | 4;

export interface EditorPrefs {
  autocomplete: boolean;
  autoClose: boolean;
  minimap: boolean;
  fontSize: number;
  tabSize: TabSize;
  template: string | null;
}

export const TAB_SIZES: readonly TabSize[] = [2, 4];
export const FONT_SIZE = { min: 10, max: 24 };

const BASE_TEMPLATE = `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    
    return 0;
}
`;

export const defaultTemplate = (tabSize: TabSize) =>
  BASE_TEMPLATE.replace(/^(?: {4})+/gm, (indent) => ' '.repeat((indent.length / 4) * tabSize));

export const startingCode = (prefs: EditorPrefs) => prefs.template ?? defaultTemplate(prefs.tabSize);

export function startPosition(code: string): { line: number; column: number } | null {
  const lines = code.split('\n');
  const i = lines.findIndex((l) => l.length > 0 && l.trim() === '');
  return i < 0 ? null : { line: i + 1, column: lines[i].length + 1 };
}

export const defaultPrefs = (fontSize: number): EditorPrefs => ({
  autocomplete: true,
  autoClose: true,
  minimap: true,
  fontSize,
  tabSize: 4,
  template: null,
});

export const samePrefs = (a: EditorPrefs, b: EditorPrefs) => (Object.keys(a) as (keyof EditorPrefs)[]).every((k) => a[k] === b[k]);

export function normalizePrefs(saved: unknown, defaults: EditorPrefs): EditorPrefs {
  const s = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
  const fontSize = Number(s.fontSize);
  return {
    autocomplete: typeof s.autocomplete === 'boolean' ? s.autocomplete : defaults.autocomplete,
    autoClose: typeof s.autoClose === 'boolean' ? s.autoClose : defaults.autoClose,
    minimap: typeof s.minimap === 'boolean' ? s.minimap : defaults.minimap,
    fontSize: Number.isInteger(fontSize) && fontSize >= FONT_SIZE.min && fontSize <= FONT_SIZE.max ? fontSize : defaults.fontSize,
    tabSize: s.tabSize === 2 ? 2 : defaults.tabSize,
    template: typeof s.template === 'string' && s.template.length <= LIMITS.templateChars ? s.template : null,
  };
}
