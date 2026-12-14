import type { Store } from '../services/store';
import type { CursorState } from '../services/workspace';
import { useStore } from './hooks/useStore';
import { FileIcon, Icon } from './Icon';

export function Breadcrumbs({ fileName, cursor }: { fileName: string; cursor: Store<CursorState> }) {
  const scopes = useStore(cursor, (c) => c.scopes);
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
