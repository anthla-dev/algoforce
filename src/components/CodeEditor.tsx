import { useEffect, useMemo, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import type { Diagnostic } from '../types';
import type { EditorPrefs } from '../prefs';
import { EDITOR_THEME } from '../theme';

interface Props {
  path: string;
  language: string;
  value: string;
  markers: Diagnostic[];
  onChange: (value: string) => void;
  onRun: (mode: 'all' | 'failing') => void;
  onDownload: () => void;
  revealLine: Reveal | null;
  prefs: EditorPrefs;
}

export interface Reveal {
  line: number;
  column?: number;
  nonce: number;
}

const nothingFocused = () => !document.activeElement || document.activeElement === document.body;

function reveal(editor: Monaco.editor.IStandaloneCodeEditor, at: Reveal, focus = true) {
  const model = editor.getModel();
  if (!model) return;
  const lineNumber = Math.min(Math.max(1, at.line), model.getLineCount());
  const column = Math.min(at.column ?? 1, model.getLineMaxColumn(lineNumber));
  editor.setPosition({ lineNumber, column });
  editor.revealLineInCenterIfOutsideViewport(lineNumber);
  if (focus) editor.focus();
}

export function editorOptions(prefs: EditorPrefs, inDialog: boolean): Monaco.editor.IStandaloneEditorConstructionOptions {
  const suggest = prefs.autocomplete;
  const closing = prefs.autoClose ? 'languageDefined' : 'never';
  return {
    fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
    fontSize: prefs.fontSize,
    lineHeight: Math.round(prefs.fontSize * 1.5),
    tabSize: prefs.tabSize,
    insertSpaces: true,
    detectIndentation: false,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    automaticLayout: true,
    padding: { top: 12, bottom: 12 },
    renderLineHighlight: 'line',
    bracketPairColorization: { enabled: true },
    scrollbar: { useShadows: false },
    overviewRulerBorder: false,
    smoothScrolling: true,
    fixedOverflowWidgets: !inDialog,
    quickSuggestions: suggest ? { other: 'on', comments: 'off', strings: 'off' } : false,
    suggestOnTriggerCharacters: suggest,
    wordBasedSuggestions: suggest ? 'matchingDocuments' : 'off',
    snippetSuggestions: suggest ? 'inline' : 'none',
    parameterHints: { enabled: suggest },
    inlineSuggest: { enabled: suggest },
    autoClosingBrackets: closing,
    autoClosingQuotes: closing,
  };
}

export const applyIndent = (editor: Monaco.editor.IStandaloneCodeEditor | null, tabSize: number) =>
  editor?.getModel()?.updateOptions({ tabSize, indentSize: tabSize, insertSpaces: true });

export function CodeEditor({ path, language, value, markers, onChange, onRun, onDownload, revealLine, prefs }: Props) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const handlers = useRef({ onRun, onDownload });
  handlers.current = { onRun, onDownload };
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const revealRef = useRef(revealLine);
  revealRef.current = revealLine;

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    const { KeyMod, KeyCode } = monaco;
    editor.createContextKey('algoforceMainEditor', true);
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.Enter, () => handlers.current.onRun('all'), 'algoforceMainEditor');
    editor.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter, () => handlers.current.onRun('failing'), 'algoforceMainEditor');
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => handlers.current.onDownload(), 'algoforceMainEditor');
    applyIndent(editor, prefsRef.current.tabSize);
    if (revealRef.current) reveal(editor, revealRef.current, nothingFocused());
    else if (nothingFocused()) editor.focus();
  };

  useEffect(() => {
    applyIndent(editorRef.current, prefs.tabSize);
  }, [prefs.tabSize, path]);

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
    if (editorRef.current && revealLine) reveal(editorRef.current, revealLine);
  }, [revealLine]);

  const options = useMemo(() => editorOptions(prefs, false), [prefs]);

  return (
    <Editor
      path={path}
      language={language}
      value={value}
      theme={EDITOR_THEME}
      onMount={onMount}
      onChange={(v) => onChange(v ?? '')}
      options={options}
    />
  );
}
