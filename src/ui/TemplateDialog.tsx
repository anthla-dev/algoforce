import { useRef, useState } from 'react';
import { LIMITS } from '../core/limits';
import { defaultTemplate, startingCode } from '../core/prefs';
import type { Workspace } from '../services/workspace';
import { useModal } from './hooks/useModal';
import { useStore } from './hooks/useStore';
import { TemplateEditor } from './widgets/TemplateEditor';

interface Props {
  workspace: Workspace;
  open: boolean;
  onClose: () => void;
}

function TemplateForm({ workspace, onClose }: Omit<Props, 'open'>) {
  const prefs = useStore(workspace.prefs);
  const defaultValue = defaultTemplate(prefs.tabSize);
  const [draft, setDraft] = useState(() => startingCode(prefs));
  const tooLong = draft.length > LIMITS.templateChars;

  const save = () => {
    workspace.updatePrefs({ template: draft === defaultValue ? null : draft });
    onClose();
  };

  return (
    <div className="template-body">
      <header className="settings-head">
        <h2 id="template-title">Starting template</h2>
      </header>
      <p className="settings-note">New problems start with this code.</p>
      <div className="template-editor">
        <TemplateEditor value={draft} prefs={prefs} onChange={setDraft} />
      </div>
      {tooLong && (
        <p className="template-error" role="alert">
          The template is {draft.length.toLocaleString()} characters. Shorten it to {LIMITS.templateChars.toLocaleString()} or fewer to save it.
        </p>
      )}
      <footer className="template-actions">
        <button type="button" className="ghost" onClick={() => setDraft(defaultValue)} disabled={draft === defaultValue}>
          Restore default
        </button>
        <span className="spacer" />
        <button type="button" className="ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="run" onClick={save} disabled={tooLong}>Save</button>
      </footer>
    </div>
  );
}

export function TemplateDialog({ workspace, open, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useModal(ref, open);
  return (
    <dialog ref={ref} className="template-dialog" aria-labelledby="template-title" onClose={onClose}>
      {open && <TemplateForm workspace={workspace} onClose={onClose} />}
    </dialog>
  );
}
