import { useEffect, useMemo, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { LIMITS } from '../core/limits';
import type { EditorPrefs } from '../core/prefs';
import { applyIndent, editorOptions } from './widgets/CodeEditor';
import { CPP, EDITOR_THEME } from './widgets/editor-theme';

interface Props {
  open: boolean;
  value: string;
  defaultValue: string;
  prefs: EditorPrefs;
  onSave: (template: string | null) => void;
  onClose: () => void;
}

export function TemplateDialog({ open, value, defaultValue, prefs, onSave, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      setDraft(value);
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) dialog.close();
  }, [open]);

  const options = useMemo(() => editorOptions(prefs, true), [prefs]);
  const onMount: OnMount = (editor) => {
    applyIndent(editor, prefs.tabSize);
    editor.focus();
  };
  const tooLong = draft.length > LIMITS.templateChars;

  const save = () => {
    onSave(draft === defaultValue ? null : draft);
    onClose();
  };

  return (
    <dialog ref={ref} className="template-dialog" aria-labelledby="template-title" onClose={onClose}>
      <div className="template-body">
        <header className="settings-head">
          <h2 id="template-title">Starting template</h2>
        </header>
        <p className="settings-note">New problems start with this code.</p>
        <div className="template-editor">
          {open && (
            <Editor
              path="template.cpp"
              language={CPP}
              theme={EDITOR_THEME}
              value={draft}
              onChange={(v) => setDraft(v ?? '')}
              options={options}
              onMount={onMount}
            />
          )}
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
    </dialog>
  );
}
