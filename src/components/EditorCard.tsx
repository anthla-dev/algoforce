import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useCursor } from '../cursor';
import { AREA_TITLES, type AreaId, type ViewId } from '../layout';
import { SOURCE } from '../terminal/gpp';
import type { DropHint } from './Area';
import { FileIcon } from './FilesView';
import { Icon } from './Icon';
import { RenameInput } from './RenameInput';

export interface EditorTabsProps {
  tabs: string[];
  active: string;
  onSelect: (name: string) => void;
  onClose: (name: string) => void;
  onNew: () => void;
  canCreate: boolean;
  check: (name: string, current: string) => string | null;
  onRename: (from: string, to: string) => void;
}

interface Props {
  editorTabs: EditorTabsProps;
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
      <span className="crumb"><FileIcon name={fileName} />{fileName}</span>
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

function Tabs({ tabs, active, onSelect, onClose, onNew, canCreate, check, onRename }: EditorTabsProps) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const keys = (name: string) => (e: KeyboardEvent) => {
    if (renaming) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect(name);
    } else if (e.key === 'F2' && name !== SOURCE) setRenaming(name);
  };
  return (
    <div className="editor-tabs" role="tablist" aria-label="Open files">
      {tabs.map((name, i) => {
        const selected = name === active;
        const shape = [
          !selected && tabs[i + 1] === active && ' before-active',
          !selected && tabs[i - 1] === active && ' after-active',
          !selected && i > 0 && tabs[i - 1] !== active && ' separated',
        ].filter(Boolean).join('');
        return (
          <div
            key={name}
            className={`editor-tab${shape}`}
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            title={name === SOURCE ? 'main.cpp, your solution. The terminal compiles it with g++ main.cpp' : `${name}. Double-click to rename`}
            onClick={() => onSelect(name)}
            onMouseDown={(e) => {
              if (e.button === 1 && name !== SOURCE) {
                e.preventDefault();
                onClose(name);
              }
            }}
            onDoubleClick={() => name !== SOURCE && setRenaming(name)}
            onKeyDown={keys(name)}
          >
            <FileIcon name={name} />
            {renaming === name ? (
              <RenameInput
                initial={name}
                label={`New name for ${name}`}
                check={(n) => check(n, name)}
                onCommit={(n) => {
                  setRenaming(null);
                  onRename(name, n);
                }}
                onCancel={() => setRenaming(null)}
              />
            ) : (
              <span className="tab-name">{name}</span>
            )}
            {name !== SOURCE && (
              <button
                type="button"
                className="tab-close"
                title="Close (the file stays in the Explorer)"
                aria-label={`Close ${name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(name);
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </div>
        );
      })}
      <div className={`editor-fill${tabs[tabs.length - 1] === active ? ' after-active' : ''}`}>
        <button
          type="button"
          className="area-action"
          onClick={onNew}
          disabled={!canCreate}
          title={canCreate ? 'New file for a test input (in1, in2, …)' : 'A problem can have at most 50 files'}
          aria-label="New file"
        >
          <Icon name="add" />
        </button>
      </div>
    </div>
  );
}

export function EditorCard({ editorTabs, dragging, hint, onHint, onDrop, children }: Props) {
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
      <Tabs {...editorTabs} />
      <Breadcrumbs fileName={editorTabs.active} />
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
