import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';

import './ui/styles.css';

import App from './ui/App';
import { loadWorkspace } from './services/storage';
import { registerTheme } from './ui/widgets/editor-theme';
import { DEFAULT_FONT_SIZE, MONO_FONT } from './palette';

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

registerTheme();
document.documentElement.style.setProperty('--mono', MONO_FONT);

document.fonts?.addEventListener('loadingdone', () => monaco.editor.remeasureFonts());

const editorFont = Promise.race([
  document.fonts?.load(`${DEFAULT_FONT_SIZE}px ${MONO_FONT}`).catch(() => undefined),
  new Promise((resolve) => setTimeout(resolve, 1000)),
]);

Promise.all([loadWorkspace(), editorFont]).then(([workspace]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App workspace={workspace} />
    </StrictMode>,
  );
});
