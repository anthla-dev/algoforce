import { useEffect, useMemo, useRef } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import type * as Monaco from 'monaco-editor';
import { editor as monacoEditor } from 'monaco-editor';
import type { Diagnostic } from '../../core/diagnostics';
import type { EditorPrefs } from '../../core/prefs';
import { enclosingScopes } from '../../core/symbols';
import type { CursorState, Reveal } from '../../services/workspace';
import { useLatest } from '../hooks/useLatest';
import { CPP, EDITOR_THEME } from './editor-theme';
import { applyIndent, editorOptions, type CodeEditorInstance } from './monaco';

interface Props {
  path: string;
  files: readonly string[];
  generation: number;
  language: string;
  value: string;
  markers: readonly Diagnostic[];
  prefs: EditorPrefs;
  reveal: Reveal | null;
  focusRequest: number;
  onChange: (value: string) => void;
  onRun: (scope: 'all' | 'failing') => void;
  onDownload: () => void;
  onCursor: (cursor: CursorState) => void;
}

const SIZE_WAIT_MS = 1000;

const nothingFocused = () => !document.activeElement || document.activeElement === document.body;

function revealAt(editor: CodeEditorInstance, at: Reveal, focus = true) {
  const model = editor.getModel();
  if (!model) return;
  const lineNumber = Math.min(Math.max(1, at.line), model.getLineCount());
  const column = Math.min(at.column ?? 1, model.getLineMaxColumn(lineNumber));
  editor.setPosition({ lineNumber, column });
  editor.revealLineInCenterIfOutsideViewport(lineNumber);
  if (focus) editor.focus();
}

function whenSized(editor: CodeEditorInstance, fn: () => void) {
  const roomy = (height: number) => height >= 3 * editor.getOption(monacoEditor.EditorOption.lineHeight);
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
  const timer = setTimeout(run, SIZE_WAIT_MS);
}

function showValue(editor: CodeEditorInstance, value: string) {
  const model = editor.getModel();
  if (!model || model.getValue() === value) return;
  editor.executeEdits('', [{ range: model.getFullModelRange(), text: value, forceMoveMarkers: true }]);
  editor.pushUndoStop();
}

function trackCursor(editor: CodeEditorInstance, report: (cursor: CursorState) => void) {
  let frame = 0;
  const update = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const model = editor.getModel();
      const pos = editor.getPosition();
      if (!model || !pos) return;
      const selected = editor.getSelections()?.reduce((n, sel) => n + model.getValueLengthInRange(sel), 0) ?? 0;
      const scopes = model.getLanguageId() === CPP ? enclosingScopes(model.getValue(), model.getOffsetAt(pos)) : [];
      report({ line: pos.lineNumber, column: pos.column, selected, scopes });
    });
  };
  editor.onDidChangeCursorSelection(update);
  editor.onDidChangeModelContent(update);
  editor.onDidChangeModel(update);
  update();
}

export function CodeEditor(props: Props) {
  const { path, files, generation, language, value, markers, prefs, reveal, focusRequest, onChange } = props;
  const editorRef = useRef<CodeEditorInstance | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const latest = useLatest(props);
  const shown = useRef(new Set<string>());

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    const { KeyMod, KeyCode } = monaco;
    editor.createContextKey('algoforceMainEditor', true);
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.Enter, () => latest.current.onRun('all'), 'algoforceMainEditor');
    editor.addCommand(KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter, () => latest.current.onRun('failing'), 'algoforceMainEditor');
    editor.addCommand(KeyMod.CtrlCmd | KeyCode.KeyS, () => latest.current.onDownload(), 'algoforceMainEditor');
    applyIndent(editor, latest.current.prefs.tabSize);
    showValue(editor, latest.current.value);
    trackCursor(editor, (cursor) => latest.current.onCursor(cursor));
    whenSized(editor, () => {
      const at = latest.current.reveal;
      if (at) revealAt(editor, at, nothingFocused());
      else if (nothingFocused()) editor.focus();
    });
  };

  useEffect(() => {
    applyIndent(editorRef.current, prefs.tabSize);
  }, [prefs.tabSize, path]);

  useEffect(() => {
    if (editorRef.current) showValue(editorRef.current, latest.current.value);
  }, [path, latest]);

  useEffect(() => {
    const monaco = monacoRef.current;
    shown.current.add(path);
    if (!monaco) return;
    for (const name of shown.current) {
      if (name === path || files.includes(name)) continue;
      monaco.editor.getModel(monaco.Uri.parse(name))?.dispose();
      shown.current.delete(name);
    }
  }, [files, path]);

  useEffect(() => {
    if (generation) editorRef.current?.getModel()?.setValue(latest.current.value);
  }, [generation, latest]);

  useEffect(() => {
    const monaco = monacoRef.current;
    const model = editorRef.current?.getModel();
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
    if (editor && reveal) whenSized(editor, () => revealAt(editor, reveal));
  }, [reveal]);

  useEffect(() => {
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
