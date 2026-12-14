import { useCallback, useEffect, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  AREAS, AREA_TITLES, EDITOR_MIN_HEIGHT, EDITOR_MIN_WIDTH, PANEL_MIN_HEIGHT, SIDE_MIN, VIEW_TITLES,
  areaOf, moveView, setArea, type AreaId, type Layout, type ViewId,
} from '../layout';
import { Area, type DropHint } from './Area';
import { EditorCard, type EditorTabsProps } from './EditorCard';

interface Props {
  layout: Layout;
  onLayout: (update: (l: Layout) => Layout) => void;
  onResetLayout: () => void;
  onShowView: (view: ViewId) => void;
  renderView: (view: ViewId, visible: boolean) => ReactNode;
  actions: (view: ViewId) => ReactNode;
  badge: (view: ViewId) => ReactNode;
  editorTabs: EditorTabsProps;
  editor: ReactNode;
}

const GAP = 4;
const OUTER = 4;
const STRIP = 44;
const HEAD = 34;
const CHROME = 35 + 28 + OUTER;
const DRAG_TYPE = 'application/x-algoforce-view';

function useWindowSize() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return size;
}

interface Menu {
  view: ViewId;
  x: number;
  y: number;
}

export function Workbench({ layout, onLayout, onResetLayout, onShowView, renderView, actions, badge, editorTabs, editor }: Props) {
  const [dragging, setDragging] = useState<ViewId | null>(null);
  const [hint, setHintState] = useState<DropHint>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const draggingRef = useRef<ViewId | null>(null);
  const hintRef = useRef<DropHint>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { width, height } = useWindowSize();

  const setHint = useCallback((h: DropHint) => {
    hintRef.current = h;
    setHintState(h);
  }, []);

  // Sizes as drawn: saved sizes, squeezed when the window is too small for them.
  const sideWidth = (id: 'left' | 'right') => {
    const a = layout[id];
    return !a.views.length ? 0 : a.open ? a.size : STRIP;
  };
  const widths = { left: sideWidth('left'), right: sideWidth('right') };
  const gaps = { left: widths.left ? GAP : 0, right: widths.right ? GAP : 0 };
  let over = widths.left + widths.right + gaps.left + gaps.right + 2 * OUTER + EDITOR_MIN_WIDTH - width;
  for (const id of ['right', 'left'] as const) {
    if (over <= 0 || !layout[id].open || !layout[id].views.length) continue;
    const cut = Math.min(over, widths[id] - SIDE_MIN);
    widths[id] -= cut;
    over -= cut;
  }
  const bottom = layout.bottom;
  const centerHeight = height - CHROME;
  const bottomHeight = !bottom.views.length ? 0 : !bottom.open ? HEAD
    : Math.max(PANEL_MIN_HEIGHT, Math.min(bottom.size, centerHeight - GAP - EDITOR_MIN_HEIGHT));

  const startResize = (id: AreaId) => (e: ReactPointerEvent) => {
    const area = layout[id];
    if (!area.open || !area.views.length || e.button !== 0) return;
    e.preventDefault();
    const vertical = id === 'bottom';
    const origin = vertical ? e.clientY : e.clientX;
    const startSize = vertical ? bottomHeight : widths[id as 'left' | 'right'];
    const sign = id === 'left' ? 1 : -1;
    const min = vertical ? PANEL_MIN_HEIGHT : SIDE_MIN;
    const max = vertical
      ? Math.max(min, centerHeight - GAP - EDITOR_MIN_HEIGHT)
      : Math.max(min, width - 2 * OUTER - 2 * GAP - EDITOR_MIN_WIDTH - widths[id === 'left' ? 'right' : 'left']);
    document.body.classList.add(vertical ? 'resizing-rows' : 'resizing-cols');
    const move = (ev: PointerEvent) => {
      const raw = startSize + sign * ((vertical ? ev.clientY : ev.clientX) - origin);
      // Like VS Code, dragging well past the smallest size hides the area.
      onLayout((l) => raw < min / 2
        ? setArea(l, id, { open: false })
        : setArea(l, id, { open: true, size: Math.round(Math.min(max, Math.max(min, raw))) }));
    };
    const up = () => {
      document.body.classList.remove('resizing-rows', 'resizing-cols');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const endDrag = useCallback(() => {
    draggingRef.current = null;
    setDragging(null);
    setHint(null);
  }, [setHint]);

  const startDrag = (view: ViewId, e: DragEvent) => {
    e.dataTransfer.setData(DRAG_TYPE, view);
    e.dataTransfer.effectAllowed = 'move';
    draggingRef.current = view;
    setMenu(null);
    // Changing the page during dragstart makes Chrome cancel the drag, so the drop targets appear a moment later.
    setTimeout(() => {
      if (draggingRef.current === view) setDragging(view);
    }, 0);
  };

  const drop = () => {
    const view = draggingRef.current;
    const h = hintRef.current;
    if (view && h) onLayout((l) => ('edge' in h ? moveView(l, view, h.edge) : moveView(l, view, h.area, h.index)));
    endDrag();
  };

  useEffect(() => {
    if (!dragging) return;
    const clear = () => {
      if (hintRef.current) setHint(null);
    };
    document.addEventListener('dragover', clear);
    return () => document.removeEventListener('dragover', clear);
  }, [dragging, setHint]);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
    };
  }, [menu]);

  const area = (id: AreaId) => layout[id].views.length > 0 && (
    <Area
      id={id}
      area={layout[id]}
      dragging={dragging}
      hint={hint}
      renderView={renderView}
      actions={actions}
      badge={badge}
      onSelect={onShowView}
      onToggle={() => onLayout((l) => setArea(l, id, { open: !l[id].open }))}
      onDragStart={startDrag}
      onDragEnd={endDrag}
      onHint={setHint}
      onDrop={drop}
      onMenu={(view, x, y) => setMenu({ view, x, y })}
    />
  );

  const sash = (id: AreaId) => {
    const active = layout[id].open && layout[id].views.length > 0;
    return (
      <div
        className={`sash sash-${id}${active ? ' active' : ''}`}
        onPointerDown={startResize(id)}
        role={active ? 'separator' : undefined}
        aria-orientation={id === 'bottom' ? 'horizontal' : 'vertical'}
        aria-label={active ? `Resize the ${AREA_TITLES[id]}` : undefined}
      />
    );
  };

  const moveTo = (view: ViewId, to: AreaId) => {
    setMenu(null);
    onLayout((l) => moveView(l, view, to));
  };

  return (
    <div
      className={`workbench${dragging ? ' dragging' : ''}`}
      style={{ gridTemplateColumns: `${widths.left}px ${gaps.left}px minmax(0, 1fr) ${gaps.right}px ${widths.right}px` }}
    >
      {area('left')}
      {sash('left')}
      <div className="center" style={{ gridTemplateRows: `minmax(0, 1fr) ${bottomHeight ? GAP : 0}px ${bottomHeight}px` }}>
        <EditorCard editorTabs={editorTabs} dragging={dragging} hint={hint} onHint={setHint} onDrop={drop}>
          {editor}
        </EditorCard>
        {sash('bottom')}
        {area('bottom')}
      </div>
      {sash('right')}
      {area('right')}
      {menu && (
        <div
          ref={menuRef}
          className="context-menu"
          role="menu"
          aria-label={`${VIEW_TITLES[menu.view]} view`}
          style={{ left: Math.min(menu.x, width - 240), top: Math.min(menu.y, height - 150) }}
        >
          {AREAS.filter((id) => id !== areaOf(layout, menu.view)).map((id) => (
            <button key={id} type="button" role="menuitem" onClick={() => moveTo(menu.view, id)}>
              Move to the {AREA_TITLES[id]}
            </button>
          ))}
          <div className="menu-separator" role="separator" />
          <button type="button" role="menuitem" onClick={() => { setMenu(null); onResetLayout(); }}>Reset layout</button>
        </div>
      )}
    </div>
  );
}
