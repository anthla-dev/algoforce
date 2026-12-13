import { useEffect, useMemo, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import type { Diagnostic } from '../types';
import type { EditorPrefs } from './SettingsDialog';

interface Props {
  path: string;
  language: string;
  value: string;
  markers: Diagnostic[];
  onChange: (value: string) => void;
  onRun: (mode: 'all' | 'failing') => void;
  onDownload: () => void;
  revealLine: { line: number; nonce: number } | null;
  prefs: EditorPrefs;
}

export function CodeEditor({ path, language, value, markers, onChange, onRun, onDownload, revealLine, prefs }: Props) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const handlers = useRef({ onRun, onDownload });
  handlers.current = { onRun, onDownload };

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    const { KeyMod, KeyCode } = monaco;
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.Enter, () => handlers.current.onRun('all'));
    editor.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter, () => handlers.current.onRun('failing'));
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => handlers.current.onDownload());
    editor.focus();
  };

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    const model = editor?.getModel();
    if (!monaco || !model) return;
    monaco.editor.setModelMarkers(
      model,
      'algoforce',
      markers.map((d) => ({
        startLineNumber: d.line,
        startColumn: d.column,
        endLineNumber: d.line,
        endColumn: model.getLineMaxColumn(Math.min(d.line, model.getLineCount())),
        message: d.message,
        severity: d.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error,
      })),
    );
  }, [markers, path]);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !revealLine) return;
    editor.revealLineInCenter(revealLine.line);
    editor.setPosition({ lineNumber: revealLine.line, column: 1 });
    editor.focus();
  }, [revealLine]);

  const options = useMemo<Monaco.editor.IStandaloneEditorConstructionOptions>(() => {
    const suggest = prefs.autocomplete;
    const closing = prefs.autoClose ? 'languageDefined' : 'never';
    return {
      fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
      fontSize: prefs.fontSize,
      lineHeight: Math.round(prefs.fontSize * 1.5),
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      automaticLayout: true,
      tabSize: 4,
      padding: { top: 12, bottom: 12 },
      renderLineHighlight: 'line',
      smoothScrolling: true,
      fixedOverflowWidgets: true,
      quickSuggestions: suggest ? { other: 'on', comments: 'off', strings: 'off' } : false,
      suggestOnTriggerCharacters: suggest,
      wordBasedSuggestions: suggest ? 'matchingDocuments' : 'off',
      snippetSuggestions: suggest ? 'inline' : 'none',
      parameterHints: { enabled: suggest },
      inlineSuggest: { enabled: suggest },
      autoClosingBrackets: closing,
      autoClosingQuotes: closing,
    };
  }, [prefs.autocomplete, prefs.autoClose, prefs.fontSize]);

  return (
    <Editor
      path={path}
      language={language}
      value={value}
      theme="algoforce-ink"
      onMount={onMount}
      onChange={(v) => onChange(v ?? '')}
      options={options}
    />
  );
}
