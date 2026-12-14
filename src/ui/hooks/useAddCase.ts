import { useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { Workspace } from '../../services/workspace';

export type CaseCards = RefObject<Record<string, HTMLElement | null>>;

export function useAddCase(workspace: Workspace) {
  const cards = useRef<Record<string, HTMLElement | null>>({});
  const add = () => {
    let id = '';
    flushSync(() => {
      id = workspace.addCase();
    });
    cards.current[id]?.scrollIntoView({ block: 'nearest' });
  };
  return { cards, add };
}
