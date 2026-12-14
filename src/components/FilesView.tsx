import { useState } from 'react';
import { SOURCE } from '../terminal/gpp';
import { fileText } from '../terminal/parse';
import { isCpp } from '../tabs';
import { CppIcon, Icon } from './Icon';
import { RenameInput } from './RenameInput';

interface Props {
  files: Record<string, string>;
  active: string;
  onOpen: (name: string) => void;
  onRename: (from: string, to: string) => void;
  onDelete: (name: string) => void;
  check: (name: string, current: string) => string | null;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

export const FileIcon = ({ name }: { name: string }) => (isCpp(name) ? <CppIcon /> : <Icon name="file" className="file-glyph" />);

/** The Explorer: main.cpp and every file the problem has, in VS Code's list style. */
export function FilesView({ files, active, onOpen, onRename, onDelete, check }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const names = [SOURCE, ...Object.keys(files).sort(byName)];
  return (
    <div className="explorer">
      <ul role="tree" aria-label="Files">
        {names.map((name) => (
          <li
            key={name}
            role="treeitem"
            aria-selected={name === active}
            tabIndex={0}
            className={`explorer-row${name === active ? ' active' : ''}`}
            title={name === SOURCE ? 'main.cpp, your solution' : `${name}, ${(fileText(files, name) ?? '').length.toLocaleString()} characters`}
            onClick={() => onOpen(name)}
            onKeyDown={(e) => {
              if (renaming) return;
              if (e.key === 'Enter') onOpen(name);
              else if (e.key === 'F2' && name !== SOURCE) setRenaming(name);
              else if (e.key === 'Delete' && name !== SOURCE) onDelete(name);
            }}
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
              <span className="explorer-name">{name}</span>
            )}
            {name !== SOURCE && renaming !== name && (
              <span className="explorer-actions">
                <button type="button" className="area-action" title="Rename (F2)" aria-label={`Rename ${name}`}
                  onClick={(e) => { e.stopPropagation(); setRenaming(name); }}>
                  <Icon name="edit" />
                </button>
                <button type="button" className="area-action" title="Delete" aria-label={`Delete ${name}`}
                  onClick={(e) => { e.stopPropagation(); onDelete(name); }}>
                  <Icon name="trash" />
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {names.length === 1 && (
        <p className="view-empty explorer-hint">
          Add a test input with New file. It opens as in1 beside main.cpp, and the terminal can read it: ./main &lt; in1
        </p>
      )}
    </div>
  );
}
