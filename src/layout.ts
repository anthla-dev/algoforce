export type PanelTab = 'output' | 'terminal';

export interface Layout {
  panelOpen: boolean;
  panelHeight: number;
  panelTab: PanelTab;
}

export const PANEL_MIN_HEIGHT = 120;
export const EDITOR_MIN_HEIGHT = 200;

const KEY = 'algoforce.panel';

export function loadLayout(): Layout {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch {}
  const height = Number(saved.panelHeight);
  return {
    panelOpen: typeof saved.panelOpen === 'boolean' ? saved.panelOpen : true,
    panelHeight: Number.isFinite(height) && height >= PANEL_MIN_HEIGHT && height <= 2000 ? Math.round(height) : 240,
    panelTab: saved.panelTab === 'output' ? 'output' : 'terminal',
  };
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {}
}
