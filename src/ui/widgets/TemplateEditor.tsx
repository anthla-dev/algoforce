import { useMemo } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type { EditorPrefs } from '../../core/prefs';
import { CPP, EDITOR_THEME } from './editor-theme';
import { applyIndent, editorOptions } from './monaco';

interface Props {
  value: string;
  prefs: EditorPrefs;
  onChange: (value: string) => void;
}

export function TemplateEditor({ value, prefs, onChange }: Props) {
  const options = useMemo(() => editorOptions(prefs, true), [prefs]);
  const onMount: OnMount = (editor) => {
    applyIndent(editor, prefs.tabSize);
    editor.focus();
  };
  return (
    <Editor
      path="template.cpp"
      language={CPP}
      theme={EDITOR_THEME}
      value={value}
      onChange={(v) => onChange(v ?? '')}
      options={options}
      onMount={onMount}
    />
  );
}
