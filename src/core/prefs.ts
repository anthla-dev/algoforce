import { DEFAULT_FONT_SIZE } from '../palette';

export type TabSize = 2 | 4;

export interface EditorPrefs {
  autocomplete: boolean;
  autoClose: boolean;
  fontSize: number;
  tabSize: TabSize;
  template: string | null;
}

export const TEMPLATE_MAX_CHARS = 64 * 1024;

const KEY = 'algoforce.settings';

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

export const FONT_SIZE = { min: 10, max: 24 };

export const defaultPrefs = (): EditorPrefs => ({
  autocomplete: true,
  autoClose: true,
  fontSize: DEFAULT_FONT_SIZE,
  tabSize: 4,
  template: null,
});

export const isDefaultPrefs = (prefs: EditorPrefs) => {
  const d = defaultPrefs();
  return (Object.keys(d) as (keyof EditorPrefs)[]).every((k) => prefs[k] === d[k]);
};

export function loadPrefs(): EditorPrefs {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch {}
  const d = defaultPrefs();
  const fontSize = Number(saved.fontSize);
  return {
    autocomplete: typeof saved.autocomplete === 'boolean' ? saved.autocomplete : d.autocomplete,
    autoClose: typeof saved.autoClose === 'boolean' ? saved.autoClose : d.autoClose,
    fontSize: Number.isInteger(fontSize) && fontSize >= FONT_SIZE.min && fontSize <= FONT_SIZE.max ? fontSize : d.fontSize,
    tabSize: saved.tabSize === 2 ? 2 : d.tabSize,
    template: typeof saved.template === 'string' && saved.template.length <= TEMPLATE_MAX_CHARS ? saved.template : null,
  };
}

export function savePrefs(prefs: EditorPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {}
}
