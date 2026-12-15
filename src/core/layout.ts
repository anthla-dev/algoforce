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

export const OPTIONAL_VIEWS = ['cases', 'output', 'terminal'] as const;
export type OptionalView = (typeof OPTIONAL_VIEWS)[number];
type EnabledViews = Record<OptionalView, boolean>;
export const ALL_VIEWS: EnabledViews = { cases: true, output: true, terminal: true };

export const VIEW_TITLES: Record<ViewId, string> = { files: 'Explorer', cases: 'Test cases', output: 'Output', terminal: 'Terminal' };
export const AREA_TITLES: Record<AreaId, string> = { left: 'left side bar', right: 'right side bar', bottom: 'bottom panel' };

export const SIDE_MIN = 220;
export const PANEL_MIN_HEIGHT = 120;
export const EDITOR_MIN_WIDTH = 320;
export const EDITOR_MIN_HEIGHT = 160;
const MAX_SIZE = 4000;

export function defaultLayout(viewportWidth: number): Layout {
  return {
    left: { views: ['files'], active: 'files', open: false, size: 300 },
    right: { views: ['cases'], active: 'cases', open: true, size: Math.round(Math.min(720, Math.max(320, viewportWidth * 0.42))) },
    bottom: { views: ['output', 'terminal'], active: 'terminal', open: true, size: 240 },
  };
}

const HOME: Record<ViewId, AreaId> = { files: 'left', cases: 'right', output: 'bottom', terminal: 'bottom' };

const isView = (v: unknown): v is ViewId => VIEWS.includes(v as ViewId);

export const isEnabled = (enabled: EnabledViews, view: ViewId) => view === 'files' || enabled[view];

export const allEnabled = (enabled: EnabledViews) => OPTIONAL_VIEWS.every((view) => enabled[view]);

export function normalizeEnabledViews(saved: unknown): EnabledViews {
  const s = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
  return { cases: s.cases !== false, output: s.output !== false, terminal: s.terminal !== false };
}

export function normalizeLayout(saved: unknown, viewportWidth: number, enabled: EnabledViews): Layout {
  const base = defaultLayout(viewportWidth);
  if (!saved || typeof saved !== 'object') return withViews(base, enabled);
  const raw = saved as Record<string, unknown>;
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
    const savedArea = raw[HOME[v]] as { views?: unknown } | undefined;
    if (!area.views.length && Array.isArray(savedArea?.views)) area.open = false;
    area.views.push(v);
    area.active ??= v;
  }
  return withViews(out, enabled);
}

export function areaOf(layout: Layout, view: ViewId): AreaId {
  return AREAS.find((id) => layout[id].views.includes(view)) ?? HOME[view];
}

export const isVisible = (layout: Layout, view: ViewId) => {
  const area = layout[areaOf(layout, view)];
  return area.open && area.active === view;
};

function removeView(layout: Layout, view: ViewId): Layout {
  const id = areaOf(layout, view);
  const area = layout[id];
  const at = area.views.indexOf(view);
  const views = area.views.filter((v) => v !== view);
  const active = area.active === view ? views[Math.min(at, views.length - 1)] ?? null : area.active;
  return { ...layout, [id]: { ...area, views, active } };
}

export function moveView(layout: Layout, view: ViewId, to: AreaId, index?: number): Layout {
  const from = areaOf(layout, view);
  let insert = index ?? Number.POSITIVE_INFINITY;
  if (from === to && layout[from].views.indexOf(view) < insert) insert -= 1;
  const next = removeView(layout, view);
  const views = [...next[to].views];
  views.splice(Math.max(0, Math.min(insert, views.length)), 0, view);
  return { ...next, [to]: { ...next[to], views, active: view, open: true } };
}

export function withViews(layout: Layout, enabled: EnabledViews): Layout {
  return VIEWS.reduce((l, view) => {
    const present = AREAS.some((id) => l[id].views.includes(view));
    if (isEnabled(enabled, view) === present) return l;
    if (present) return removeView(l, view);
    const home = l[HOME[view]];
    return { ...l, [HOME[view]]: { ...home, views: [...home.views, view], active: home.active ?? view } };
  }, layout);
}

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
