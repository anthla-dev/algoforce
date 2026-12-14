export interface Layout {
  terminalOpen: boolean;
  terminalHeight: number;
  terminalAutoStart: boolean;
}

export const TERMINAL_MIN_HEIGHT = 120;
export const EDITOR_MIN_HEIGHT = 200;

const KEY = 'algoforce.layout';

export function loadLayout(): Layout {
  let saved: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch {}
  const height = Number(saved.terminalHeight);
  return {
    terminalOpen: typeof saved.terminalOpen === 'boolean' ? saved.terminalOpen : true,
    terminalHeight: Number.isFinite(height) && height >= TERMINAL_MIN_HEIGHT && height <= 2000 ? Math.round(height) : 240,
    terminalAutoStart: saved.terminalAutoStart === true,
  };
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {}
}
