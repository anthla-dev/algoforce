import { SOURCE, hasFile, isFileName, type Files } from './files';

export interface EditorTabs {
  open: string[];
  active: string;
}

export const ONLY_SOURCE: EditorTabs = { open: [], active: SOURCE };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export function normalizeTabs(saved: unknown): EditorTabs {
  if (!isRecord(saved)) return ONLY_SOURCE;
  const names = Array.isArray(saved.open) ? saved.open.filter((n): n is string => typeof n === 'string' && isFileName(n) && n !== SOURCE) : [];
  const open = [...new Set(names)];
  const active = typeof saved.active === 'string' && open.includes(saved.active) ? saved.active : SOURCE;
  return { open, active };
}

export function visibleTabs(tabs: EditorTabs, files: Files): EditorTabs {
  const open = tabs.open.filter((n) => hasFile(files, n));
  return { open, active: open.includes(tabs.active) ? tabs.active : SOURCE };
}

export function openTab(tabs: EditorTabs, name: string): EditorTabs {
  return { open: name === SOURCE || tabs.open.includes(name) ? tabs.open : [...tabs.open, name], active: name };
}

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
