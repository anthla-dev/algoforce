import { SOURCE, isCppFile } from './terminal/gpp';
import { MAX_FILES } from './terminal/limits';
import { hasFile, isFileName } from './terminal/parse';

/** Which files have editor tabs, and which tab is showing. main.cpp always has the first tab. */
export interface EditorTabs {
  open: string[];
  active: string;
}

const KEY = 'algoforce.tabs';

export const isCpp = (name: string) => name === SOURCE || isCppFile(name);

export function loadTabs(): EditorTabs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<EditorTabs> | null;
    const open = Array.isArray(saved?.open) ? [...new Set(saved.open.filter((n): n is string => typeof n === 'string' && isFileName(n) && n !== SOURCE))] : [];
    const active = typeof saved?.active === 'string' && open.includes(saved.active) ? saved.active : SOURCE;
    return { open, active };
  } catch {
    return { open: [], active: SOURCE };
  }
}

export function saveTabs(tabs: EditorTabs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(tabs));
  } catch {}
}

/** The tabs that still have a file behind them; a file removed in the terminal loses its tab. */
export function visibleTabs(tabs: EditorTabs, files: Record<string, string>): EditorTabs {
  const open = tabs.open.filter((n) => hasFile(files, n));
  return { open, active: open.includes(tabs.active) ? tabs.active : SOURCE };
}

export function openTab(tabs: EditorTabs, name: string): EditorTabs {
  return { open: name === SOURCE || tabs.open.includes(name) ? tabs.open : [...tabs.open, name], active: name };
}

/** Closes a tab and, if it was showing, shows the one to its left, as VS Code does. */
export function closeTab(tabs: EditorTabs, name: string): EditorTabs {
  const i = tabs.open.indexOf(name);
  if (i < 0) return tabs;
  const open = tabs.open.filter((n) => n !== name);
  const active = tabs.active === name ? open[i - 1] ?? open[i] ?? SOURCE : tabs.active;
  return { open, active };
}

export const renameTab = (tabs: EditorTabs, from: string, to: string): EditorTabs => ({
  open: tabs.open.map((n) => (n === from ? to : n)),
  active: tabs.active === from ? to : tabs.active,
});

/** The next free name for a test input: in1, in2, … */
export function nextInputName(files: Record<string, string>): string {
  for (let k = 1; ; k++) if (!hasFile(files, `in${k}`)) return `in${k}`;
}

/** Why a file can't be given this name, or null if it can. */
export function nameProblem(name: string, files: Record<string, string>, current?: string): string | null {
  if (!name) return 'Type a name';
  if (name === current) return null;
  if (name === SOURCE) return 'main.cpp is the solution';
  if (!isFileName(name)) return 'Use letters, digits, dots, dashes and underscores';
  if (hasFile(files, name)) return `${name} already exists`;
  if (current === undefined && Object.keys(files).length >= MAX_FILES) return `A problem can have at most ${MAX_FILES} files`;
  return null;
}
