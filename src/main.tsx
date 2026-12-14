import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import App from './App';
import { loadWorkspace } from './storage';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

monaco.editor.defineTheme('algoforce-ink', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6F8496', fontStyle: 'italic' },
    { token: 'keyword', foreground: '8FB8DE' },
    { token: 'string', foreground: 'C3D68A' },
    { token: 'number', foreground: 'E3B57A' },
    { token: 'type', foreground: 'A9D3C5' },
    { token: 'delimiter', foreground: '9AAABA' },
  ],
  colors: {
    'editor.background': '#16212B',
    'editor.foreground': '#D9E2EA',
    'editorGutter.background': '#16212B',
    'editorLineNumber.foreground': '#4C5F70',
    'editorLineNumber.activeForeground': '#A9B8C6',
    'editor.lineHighlightBackground': '#1B2833',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#2F4A63',
    'editorCursor.foreground': '#E9EEF2',
    'editorIndentGuide.background1': '#22313E',
    'editorWidget.background': '#1D2A36',
    'editorWidget.border': '#2C3B49',
    'scrollbarSlider.background': '#2C3B4988',
  },
});

document.fonts?.addEventListener('loadingdone', () => monaco.editor.remeasureFonts());

const editorFont = Promise.race([
  document.fonts?.load("14px 'JetBrains Mono Variable'").catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 2000)),
]);

Promise.all([loadWorkspace(), editorFont]).then(([workspace]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App workspace={workspace} />
    </StrictMode>,
  );
});
