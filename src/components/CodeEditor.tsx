import { useEffect, useMemo, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import { editor as monacoEditor } from 'monaco-editor';
import type { Diagnostic } from '../types';
import type { EditorPrefs } from '../prefs';
import { CPP, EDITOR_THEME } from '../theme';
import { MONO_FONT, lineHeightFor } from '../palette';
import { setCursor } from '../cursor';
import { enclosingScopes } from '../symbols';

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
  trackCursor?: boolean;
  focusRequest?: number;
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

// The editor can mount before its container has its final size (it was 5 px tall in some loads). Revealing a line then
// scrolls as if the window were a few pixels tall, and with scrollBeyondLastLine the editor stays scrolled past the top.
// So the first reveal waits until there's room for a few lines, or gives up waiting after a second.
const MonacoEditorOption = monacoEditor.EditorOption;

function whenSized(editor: Monaco.editor.IStandaloneCodeEditor, fn: () => void) {
  const roomy = (height: number) => height >= 3 * editor.getOption(MonacoEditorOption.lineHeight);
  if (roomy(editor.getLayoutInfo().height)) return fn();
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    sub.dispose();
    clearTimeout(timer);
    fn();
  };
  const sub = editor.onDidLayoutChange((info) => roomy(info.height) && run());
  const timer = setTimeout(run, 1000);
}

export function editorOptions(prefs: EditorPrefs, inDialog: boolean): Monaco.editor.IStandaloneEditorConstructionOptions {
  const suggest = prefs.autocomplete;
  const closing = prefs.autoClose ? 'languageDefined' : 'never';
  // VS Code's own editor defaults, so the code looks the same as it does there.
  return {
    fontFamily: MONO_FONT,
    fontSize: prefs.fontSize,
    lineHeight: lineHeightFor(prefs.fontSize),
    fontWeight: 'normal',
    letterSpacing: 0,
    fontLigatures: false,
    tabSize: prefs.tabSize,
    insertSpaces: true,
    detectIndentation: false,
    glyphMargin: !inDialog,
    folding: true,
    showFoldingControls: 'mouseover',
    // VS Code's text editors override Monaco's default of 5.
    lineNumbersMinChars: 3,
    overviewRulerLanes: 3,
    lineDecorationsWidth: 10,
    minimap: { enabled: !inDialog },
    stickyScroll: { enabled: !inDialog },
    scrollBeyondLastLine: !inDialog,
    automaticLayout: true,
    padding: { top: 0, bottom: 0 },
    renderLineHighlight: 'line',
    renderWhitespace: 'selection',
    bracketPairColorization: { enabled: true },
    guides: { indentation: true, bracketPairs: false },
    cursorBlinking: 'blink',
    cursorStyle: 'line',
    scrollbar: { useShadows: false, verticalScrollbarSize: 14, horizontalScrollbarSize: 10 },
    overviewRulerBorder: true,
    smoothScrolling: false,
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

export function CodeEditor({ path, language, value, markers, onChange, onRun, onDownload, revealLine, prefs, trackCursor = false, focusRequest = 0 }: Props) {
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
    if (trackCursor) {
      let frame = 0;
      const report = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const model = editor.getModel();
          const pos = editor.getPosition();
          if (!model || !pos) return;
          const selected = editor.getSelections()?.reduce((n, sel) => n + model.getValueLengthInRange(sel), 0) ?? 0;
          const code = model.getLanguageId() === CPP;
          setCursor({ line: pos.lineNumber, column: pos.column, selected, scopes: code ? enclosingScopes(model.getValue(), model.getOffsetAt(pos)) : [] });
        });
      };
      editor.onDidChangeCursorSelection(report);
      editor.onDidChangeModelContent(report);
      editor.onDidChangeModel(report);
      report();
    }
    whenSized(editor, () => {
      if (revealRef.current) reveal(editor, revealRef.current, nothingFocused());
      else if (nothingFocused()) editor.focus();
    });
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
    const editor = editorRef.current;
    if (editor && revealLine) whenSized(editor, () => reveal(editor, revealLine));
  }, [revealLine]);

  useEffect(() => {
    // Don't take the focus from a tab that is being renamed (a double-click's first click asks for the focus too).
    if (focusRequest) requestAnimationFrame(() => document.activeElement?.closest('.rename') || editorRef.current?.focus());
  }, [focusRequest]);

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
