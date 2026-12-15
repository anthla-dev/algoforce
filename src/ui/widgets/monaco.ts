import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import type { EditorPrefs } from '../../core/prefs';
import { MONO_FONT, lineHeightFor } from '../../services/platform';
import { registerTheme } from './editor-theme';

export type CodeEditorInstance = monaco.editor.IStandaloneCodeEditor;

export function setupMonaco() {
  self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
  loader.config({ monaco });
  registerTheme();
  document.fonts?.addEventListener('loadingdone', () => monaco.editor.remeasureFonts());
}

export function editorOptions(prefs: EditorPrefs, inDialog: boolean): monaco.editor.IStandaloneEditorConstructionOptions {
  const suggest = prefs.autocomplete;
  const closing = prefs.autoClose ? 'languageDefined' : 'never';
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
    lineNumbersMinChars: 3,
    overviewRulerLanes: 3,
    lineDecorationsWidth: 10,
    minimap: { enabled: prefs.minimap && !inDialog },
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

export const applyIndent = (editor: CodeEditorInstance | null, tabSize: number) =>
  editor?.getModel()?.updateOptions({ tabSize, indentSize: tabSize, insertSpaces: true });
