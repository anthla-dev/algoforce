export type ViewId = 'files' | 'cases' | 'output' | 'terminal';
export type AreaId = 'left' | 'right' | 'bottom';

export interface Area {
  views: ViewId[];
  active: ViewId | null;
  open: boolean;
  size: number;
}

export type Layout = Record<AreaId, Area>;

export const VIEWS: ViewId[] = ['files', 'cases', 'output', 'terminal'];
export const AREAS: AreaId[] = ['left', 'right', 'bottom'];

export const VIEW_TITLES: Record<ViewId, string> = { files: 'Explorer', cases: 'Test cases', output: 'Output', terminal: 'Terminal' };
export const AREA_TITLES: Record<AreaId, string> = { left: 'left side bar', right: 'right side bar', bottom: 'bottom panel' };

export const SIDE_MIN = 220;
export const PANEL_MIN_HEIGHT = 120;
export const EDITOR_MIN_WIDTH = 320;
export const EDITOR_MIN_HEIGHT = 160;
const MAX_SIZE = 4000;

const KEY = 'algoforce.layout';
const OLD_KEY = 'algoforce.panel';

const defaultSideWidth = () =>
  Math.round(Math.min(720, Math.max(320, (typeof window === 'undefined' ? 1280 : window.innerWidth) * 0.42)));

export function defaultLayout(): Layout {
  return {
    // The Explorer starts folded on the left, where its icon sits like VS Code's activity bar.
    left: { views: ['files'], active: 'files', open: false, size: 300 },
    right: { views: ['cases'], active: 'cases', open: true, size: defaultSideWidth() },
    bottom: { views: ['output', 'terminal'], active: 'terminal', open: true, size: 240 },
  };
}

const HOME: Record<ViewId, AreaId> = { files: 'left', cases: 'right', output: 'bottom', terminal: 'bottom' };

const isView = (v: unknown): v is ViewId => VIEWS.includes(v as ViewId);

/** Turns whatever was saved into a layout where every view sits in exactly one area. */
export function normalize(saved: unknown): Layout {
  const base = defaultLayout();
  const raw = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  const seen = new Set<ViewId>();
  const out = {} as Layout;
  for (const id of AREAS) {
    const a = (raw[id] && typeof raw[id] === 'object' ? raw[id] : {}) as Record<string, unknown>;
    const views = (Array.isArray(a.views) ? a.views : []).filter((v): v is ViewId => isView(v) && !seen.has(v) && !!seen.add(v));
    const size = Number(a.size);
    out[id] = {
      views,
      active: isView(a.active) && views.includes(a.active) ? a.active : views[0] ?? null,
      open: typeof a.open === 'boolean' ? a.open : true,
      size: Number.isFinite(size) && size >= (id === 'bottom' ? PANEL_MIN_HEIGHT : SIDE_MIN) && size <= MAX_SIZE ? Math.round(size) : base[id].size,
    };
  }
  for (const v of VIEWS) {
    if (seen.has(v)) continue;
    const area = out[HOME[v]];
    // A view that wasn't saved (one added since) shouldn't pop open an area the user had left empty.
    const savedArea = raw[HOME[v]] as { views?: unknown } | undefined;
    if (!area.views.length && Array.isArray(savedArea?.views)) area.open = false;
    area.views.push(v);
    area.active ??= v;
  }
  return out;
}

export function areaOf(layout: Layout, view: ViewId): AreaId {
  return AREAS.find((id) => layout[id].views.includes(view)) ?? HOME[view];
}

export const isVisible = (layout: Layout, view: ViewId) => {
  const area = layout[areaOf(layout, view)];
  return area.open && area.active === view;
};

/** Moves a view to `to`, before the view now at `index` (or to the end), and shows it there. */
export function moveView(layout: Layout, view: ViewId, to: AreaId, index?: number): Layout {
  const from = areaOf(layout, view);
  const next = { ...layout, [from]: { ...layout[from] }, [to]: { ...layout[to] } };
  const source = next[from];
  const at = source.views.indexOf(view);
  let insert = index ?? Number.POSITIVE_INFINITY;
  if (from === to && at < insert) insert -= 1;
  source.views = source.views.filter((v) => v !== view);
  if (source.active === view && from !== to) source.active = source.views[Math.min(at, source.views.length - 1)] ?? null;
  const target = next[to];
  const views = [...target.views];
  views.splice(Math.max(0, Math.min(insert, views.length)), 0, view);
  target.views = views;
  target.active = view;
  target.open = true;
  return next;
}

/** Shows a view: opens its area and makes it the selected tab. */
export function reveal(layout: Layout, view: ViewId): Layout {
  const id = areaOf(layout, view);
  const area = layout[id];
  if (area.open && area.active === view) return layout;
  return { ...layout, [id]: { ...area, open: true, active: view } };
}

export const setArea = (layout: Layout, id: AreaId, patch: Partial<Area>): Layout => ({ ...layout, [id]: { ...layout[id], ...patch } });

export function sameLayout(a: Layout, b: Layout) {
  return AREAS.every((id) => {
    const x = a[id];
    const y = b[id];
    return x.open === y.open && x.active === y.active && x.views.join() === y.views.join() && x.size === y.size;
  });
}

export function loadLayout(): Layout {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return normalize(JSON.parse(saved));
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null') as Record<string, unknown> | null;
    if (old && typeof old === 'object') {
      const layout = defaultLayout();
      return normalize({
        ...layout,
        bottom: {
          ...layout.bottom,
          open: old.panelOpen,
          size: old.panelHeight,
          active: old.panelTab === 'output' ? 'output' : 'terminal',
        },
      });
    }
  } catch {}
  return defaultLayout();
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
    localStorage.removeItem(OLD_KEY);
  } catch {}
}
