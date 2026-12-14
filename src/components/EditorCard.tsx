import { useState, type DragEvent, type ReactNode } from 'react';
import { useCursor } from '../cursor';
import { AREA_TITLES, type AreaId, type ViewId } from '../layout';
import type { DropHint } from './Area';
import { CppIcon, Icon } from './Icon';

interface Props {
  fileName: string;
  dragging: ViewId | null;
  hint: DropHint;
  onHint: (hint: DropHint) => void;
  onDrop: () => void;
  children: ReactNode;
}

function Breadcrumbs({ fileName }: { fileName: string }) {
  const { scopes } = useCursor();
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumbs">
      <span className="crumb"><CppIcon />{fileName}</span>
      {scopes.map((s, i) => (
        <span key={i} className="crumb">
          <Icon name="chevron-right" className="crumb-sep" />
          <Icon name="symbol-method" className={`symbol symbol-${s.kind}`} />
          {s.name}
        </span>
      ))}
    </nav>
  );
}

// Where a dragged view lands when it's dropped near an edge of the editor.
function edgeAt(e: DragEvent<HTMLElement>): AreaId | null {
  const r = e.currentTarget.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  const candidates: [AreaId, number][] = [['left', x], ['right', 1 - x], ['bottom', 1 - y]];
  const [edge, distance] = candidates.sort((a, b) => a[1] - b[1])[0];
  return distance < 0.34 ? edge : null;
}

export function EditorCard({ fileName, dragging, hint, onHint, onDrop, children }: Props) {
  const [focused, setFocused] = useState(false);
  const edge = hint && 'edge' in hint ? hint.edge : null;

  const over = (e: DragEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.stopPropagation();
    const at = edgeAt(e);
    if (at) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
    if (at !== edge) onHint(at ? { edge: at } : null);
  };

  return (
    <div
      className={`editor-card${focused ? ' focused' : ''}`}
      onFocus={() => setFocused(true)}
      onBlur={(e) => setFocused(e.currentTarget.contains(e.relatedTarget as Node | null))}
    >
      <div className="editor-tabs" role="tablist" aria-label="Open editors">
        <div className="editor-tab" role="tab" aria-selected="true" title={`${fileName}, the file g++ compiles in the terminal`}>
          <CppIcon />
          <span>{fileName}</span>
        </div>
        <div className="editor-fill after-active" />
      </div>
      <Breadcrumbs fileName={fileName} />
      <div className="editor">{children}</div>
      {dragging && (
        <div
          className="edge-overlay"
          onDragOver={over}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (edge) onDrop();
          }}
        >
          {edge && <div className={`edge-zone edge-${edge}`}><span>Move to the {AREA_TITLES[edge]}</span></div>}
        </div>
      )}
    </div>
  );
}
