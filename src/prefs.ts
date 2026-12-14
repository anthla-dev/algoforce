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

export function loadPrefs(): EditorPrefs {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch {}
  const fontSize = Number(saved.fontSize);
  return {
    autocomplete: typeof saved.autocomplete === 'boolean' ? saved.autocomplete : true,
    autoClose: typeof saved.autoClose === 'boolean' ? saved.autoClose : true,
    fontSize: Number.isInteger(fontSize) && fontSize >= 10 && fontSize <= 24 ? fontSize : 14,
    tabSize: saved.tabSize === 2 ? 2 : 4,
    template: typeof saved.template === 'string' && saved.template.length <= TEMPLATE_MAX_CHARS ? saved.template : null,
  };
}

export function savePrefs(prefs: EditorPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {}
}
