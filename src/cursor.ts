import { useSyncExternalStore } from 'react';
import type { Scope } from './symbols';

export interface CursorState {
  line: number;
  column: number;
  selected: number;
  scopes: Scope[];
}

let state: CursorState = { line: 1, column: 1, selected: 0, scopes: [] };
const listeners = new Set<() => void>();

const same = (a: Scope[], b: Scope[]) => a.length === b.length && a.every((s, i) => s.name === b[i].name && s.kind === b[i].kind);

export function setCursor(next: CursorState) {
  if (next.line === state.line && next.column === state.column && next.selected === state.selected && same(next.scopes, state.scopes)) return;
  state = same(next.scopes, state.scopes) ? { ...next, scopes: state.scopes } : next;
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** Where the cursor is in the main editor, for the breadcrumbs and the status bar. */
export const useCursor = () => useSyncExternalStore(subscribe, () => state);
