import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

import '@fontsource-variable/jetbrains-mono';
import './styles.css';

import App from './App';
import { loadWorkspace } from './storage';
import { registerTheme } from './theme';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

registerTheme();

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
