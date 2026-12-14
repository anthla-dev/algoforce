import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

import './ui/styles.css';

import App from './ui/App';
import { DEFAULT_FONT_SIZE, MONO_FONT } from './services/platform';
import { loadSavedWorkspace } from './services/storage';
import { registerTheme } from './ui/widgets/editor-theme';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

registerTheme();
document.documentElement.style.setProperty('--mono', MONO_FONT);

document.fonts?.addEventListener('loadingdone', () => monaco.editor.remeasureFonts());

const editorFont = Promise.race([
  document.fonts?.load(`${DEFAULT_FONT_SIZE}px ${MONO_FONT}`).catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 1000)),
]);

Promise.all([loadSavedWorkspace(), editorFont]).then(([workspace]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App workspace={workspace} />
    </StrictMode>,
  );
});
