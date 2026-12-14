import type { DragEvent, MouseEvent, ReactNode } from 'react';
import { AREA_TITLES, VIEW_TITLES, type Area as AreaState, type AreaId, type ViewId } from '../layout';
import { Icon, type IconName } from './Icon';

export const VIEW_ICONS: Record<ViewId, IconName> = { files: 'files', cases: 'beaker', output: 'output', terminal: 'terminal' };

export type DropHint = { area: AreaId; index: number; body?: boolean } | { edge: AreaId } | null;

interface Props {
  id: AreaId;
  area: AreaState;
  dragging: ViewId | null;
  hint: DropHint;
  renderView: (view: ViewId, visible: boolean) => ReactNode;
  actions: (view: ViewId) => ReactNode;
  badge: (view: ViewId) => ReactNode;
  onSelect: (view: ViewId) => void;
  onToggle: () => void;
  onDragStart: (view: ViewId, e: DragEvent) => void;
  onDragEnd: () => void;
  onHint: (hint: DropHint) => void;
  onDrop: () => void;
  onMenu: (view: ViewId, x: number, y: number) => void;
}

const CHEVRONS: Record<AreaId, { open: IconName; closed: IconName }> = {
  left: { open: 'chevron-left', closed: 'chevron-right' },
  right: { open: 'chevron-right', closed: 'chevron-left' },
  bottom: { open: 'chevron-down', closed: 'chevron-up' },
};

const capitalize = (s: string) => s[0].toUpperCase() + s.slice(1);

export function Area({ id, area, dragging, hint, renderView, actions, badge, onSelect, onToggle, onDragStart, onDragEnd, onHint, onDrop, onMenu }: Props) {
  const strip = id !== 'bottom' && !area.open;
  // A side bar with one view shows a plain title, as VS Code's do; tabs appear once a second view joins it.
  const single = id !== 'bottom' && area.open && area.views.length === 1;
  const here = hint && 'area' in hint && hint.area === id ? hint : null;

  const allow = (e: DragEvent) => {
    if (!dragging) return false;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    return true;
  };

  const overTab = (index: number, e: DragEvent<HTMLElement>) => {
    if (!allow(e)) return;
    const r = e.currentTarget.getBoundingClientRect();
    const after = strip ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    const at = index + (after ? 1 : 0);
    if (!here || here.index !== at || here.body) onHint({ area: id, index: at });
  };

  const overEnd = (e: DragEvent) => {
    if (!allow(e)) return;
    if (!here || here.index !== area.views.length || here.body) onHint({ area: id, index: area.views.length });
  };

  const overBody = (e: DragEvent) => {
    if (!allow(e)) return;
    if (!here?.body) onHint({ area: id, index: area.views.length, body: true });
  };

  const drop = (e: DragEvent) => {
    if (!dragging) return;
    e.preventDefault();
    e.stopPropagation();
    onDrop();
  };

  const menu = (view: ViewId) => (e: MouseEvent) => {
    e.preventDefault();
    onMenu(view, e.clientX, e.clientY);
  };

  // VS Code's connected tabs: the selected tab opens into the view, and the strip around it curves away from it.
  const shown = area.open ? area.active : null;
  const neighbour = (view: ViewId, other: ViewId | undefined) => view !== shown && other !== undefined && other === shown;

  const tab = (view: ViewId, index: number) => {
    const selected = view === shown;
    const marker = here && !here.body ? (here.index === index ? ' drop-before' : here.index === index + 1 && index === area.views.length - 1 ? ' drop-after' : '') : '';
    const prev = area.views[index - 1];
    const shape = strip ? '' : [
      neighbour(view, area.views[index + 1]) && ' before-active',
      neighbour(view, prev) && ' after-active',
      !selected && prev !== undefined && prev !== shown && ' separated',
    ].filter(Boolean).join('');
    return (
      <button
        key={view}
        type="button"
        role="tab"
        id={`tab-${view}`}
        className={`${strip ? 'strip-tab' : 'area-tab'}${shape}${marker}${dragging === view ? ' dragged' : ''}`}
        aria-selected={selected}
        aria-controls={`view-${view}`}
        title={strip ? VIEW_TITLES[view] : undefined}
        aria-label={strip ? VIEW_TITLES[view] : undefined}
        draggable
        onDragStart={(e) => onDragStart(view, e)}
        onDragEnd={onDragEnd}
        onDragOver={(e) => overTab(index, e)}
        onDrop={drop}
        onClick={() => onSelect(view)}
        onContextMenu={menu(view)}
      >
        {strip ? <Icon name={VIEW_ICONS[view]} /> : VIEW_TITLES[view]}
        {badge(view)}
      </button>
    );
  };

  const viewActions = area.open && area.active ? actions(area.active) : null;

  const chevron = (
    <button
      type="button"
      className="area-action chevron"
      onClick={onToggle}
      title={`${area.open ? 'Hide' : 'Show'} the ${AREA_TITLES[id]}${area.views.includes('terminal') ? ' (Ctrl+`)' : ''}`}
      aria-label={`${area.open ? 'Hide' : 'Show'} the ${AREA_TITLES[id]}`}
      aria-expanded={area.open}
    >
      <Icon name={area.open ? CHEVRONS[id].open : CHEVRONS[id].closed} />
    </button>
  );

  return (
    <section
      className={`area area-${id}${area.open ? '' : ' collapsed'}${strip ? ' folded' : ''}${single ? ' single' : ''}${here ? ' drop-target' : ''}`}
      aria-label={capitalize(AREA_TITLES[id])}
      data-area={id}
      onDragOver={overEnd}
      onDrop={drop}
    >
      {strip ? (
        <div className="area-strip" role="tablist" aria-orientation="vertical" aria-label={`${capitalize(AREA_TITLES[id])} views`}>
          {chevron}
          {area.views.map(tab)}
        </div>
      ) : (
        <header className="area-head">
          <div className="area-tabs" role="tablist" aria-label={`${capitalize(AREA_TITLES[id])} views`}>
            {area.views.map(tab)}
          </div>
          <div className={`area-fill${shown !== null && area.views[area.views.length - 1] === shown ? ' after-active' : ''}`}>
            {viewActions}
            {viewActions && <span className="action-separator" role="separator" />}
            {chevron}
          </div>
        </header>
      )}
      <div className="area-body" hidden={!area.open} onDragOver={overBody} onDrop={drop}>
        {area.views.map((view) => (
          <div key={view} id={`view-${view}`} className={`area-view view-${view}`} role="tabpanel" aria-labelledby={`tab-${view}`} hidden={view !== area.active}>
            {renderView(view, area.open && view === area.active)}
          </div>
        ))}
        {dragging && <div className={`drop-overlay${here?.body ? ' active' : ''}`} />}
      </div>
    </section>
  );
}
