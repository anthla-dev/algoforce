import { useMemo, useState } from 'react';
import { countDiagnostics, type Diagnostic } from '../core/diagnostics';
import { SOURCE, fileText, isCpp, nameProblem } from '../core/files';
import { areaOf, isVisible, setArea, type ViewId } from '../core/layout';
import { LIMITS } from '../core/limits';
import { standardLabel } from '../core/problem';
import { visibleTabs } from '../core/tabs';
import type { Workspace } from '../services/workspace';
import { Breadcrumbs } from './Breadcrumbs';
import { CasesView } from './CasesView';
import { EditorTabs } from './EditorTabs';
import { FilesView } from './FilesView';
import { useAddCase } from './hooks/useAddCase';
import { useEventListener } from './hooks/useEventListener';
import { useStore } from './hooks/useStore';
import { Icon } from './Icon';
import { OutputView } from './OutputView';
import { SettingsDialog } from './SettingsDialog';
import { StatusBar } from './StatusBar';
import { TemplateDialog } from './TemplateDialog';
import { TitleBar } from './TitleBar';
import { Workbench } from './Workbench';
import { CodeEditor } from './widgets/CodeEditor';
import { CPP } from './widgets/editor-theme';
import * as terminal from './widgets/terminal-session';
import { TerminalView } from './widgets/TerminalView';

const NO_MARKERS: Diagnostic[] = [];

const dialogOpen = () => document.querySelector('dialog[open]') !== null;

export function App({ workspace }: { workspace: Workspace }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const problem = useStore(workspace.problem);
  const prefs = useStore(workspace.prefs);
  const layout = useStore(workspace.layout);
  const views = useStore(workspace.views);
  const compile = useStore(workspace.run, (r) => r.compile);
  const editor = useStore(workspace.editor);
  const generation = useStore(workspace.generation);
  const tabs = visibleTabs(useStore(workspace.tabs), problem.files);
  const { cards, add: addCase } = useAddCase(workspace);
  const fileNames = useMemo(() => [SOURCE, ...Object.keys(problem.files)], [problem.files]);

  const active = tabs.active;
  const canCreate = Object.keys(problem.files).length < LIMITS.maxFiles;
  const checkName = (name: string, current: string) => nameProblem(name, problem.files, current);
  const { errors, warnings } = countDiagnostics(compile?.diagnostics ?? NO_MARKERS);

  const showView = (view: ViewId) => {
    if (workspace.showView(view) && view === 'terminal') terminal.show(workspace);
  };

  const deleteFile = (name: string) => {
    if (fileText(problem.files, name)?.trim() && !confirm(`Delete ${name}? It can't be brought back.`)) return;
    workspace.deleteFile(name);
  };

  useEventListener(window, 'keydown', (e) => {
    if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote' && workspace.views.get().terminal && !dialogOpen()) {
      e.preventDefault();
      const l = workspace.layout.get();
      if (isVisible(l, 'terminal')) workspace.layout.set(setArea(l, areaOf(l, 'terminal'), { open: false }));
      else showView('terminal');
      return;
    }
    if (!(e.metaKey || e.ctrlKey) || dialogOpen()) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      workspace.runCases(e.shiftKey ? 'failing' : 'all');
    } else if (e.key.toLowerCase() === 's') {
      e.preventDefault();
      workspace.download();
    }
  });

  const renderView = (view: ViewId, visible: boolean) => {
    if (view === 'files') {
      return <FilesView files={problem.files} active={active} onOpen={workspace.openFile} onRename={workspace.renameFile} onDelete={deleteFile} check={checkName} />;
    }
    if (view === 'output') return <OutputView compile={compile} canRun={views.cases} onJump={workspace.jumpTo} />;
    if (view === 'terminal') return <TerminalView workspace={workspace} visible={visible} fontSize={prefs.fontSize} />;
    return <CasesView workspace={workspace} cards={cards} onAdd={addCase} />;
  };

  const viewActions = (view: ViewId) => {
    if (view === 'files') {
      return (
        <button type="button" className="area-action" onClick={workspace.newFile} disabled={!canCreate}
          title={canCreate ? 'New file' : `A problem can have at most ${LIMITS.maxFiles} files`} aria-label="New file">
          <Icon name="new-file" />
        </button>
      );
    }
    if (view === 'terminal') {
      return (
        <button type="button" className="area-action" onClick={terminal.clear} title="Clear" aria-label="Clear the terminal">
          <Icon name="clear-all" />
        </button>
      );
    }
    if (view === 'cases') {
      return (
        <button type="button" className="area-action" onClick={addCase} disabled={problem.tests.length >= LIMITS.maxCases} title="New test case" aria-label="New test case">
          <Icon name="add" />
        </button>
      );
    }
    return null;
  };

  const badge = (view: ViewId) => view === 'output' && errors + warnings > 0 && (
    <span className={`panel-count ${errors ? 'error' : 'warning'}`} aria-label={`${errors + warnings} ${errors ? 'problems' : 'warnings'}`}>
      {errors + warnings}
    </span>
  );

  return (
    <div className="app">
      <TitleBar workspace={workspace} onSettings={() => setSettingsOpen(true)} />

      <Workbench
        layout={layout}
        onLayout={workspace.layout.update}
        onResetLayout={workspace.resetLayout}
        onShowView={showView}
        renderView={renderView}
        actions={viewActions}
        badge={badge}
        editor={(
          <>
            <EditorTabs
              tabs={[SOURCE, ...tabs.open]}
              active={active}
              canCreate={canCreate}
              check={checkName}
              onSelect={workspace.openFile}
              onClose={workspace.closeTab}
              onNew={workspace.newFile}
              onRename={workspace.renameFile}
            />
            <Breadcrumbs fileName={active} cursor={workspace.cursor} />
            <div className="editor">
              <CodeEditor
                path={active}
                files={fileNames}
                generation={generation}
                language={isCpp(active) ? CPP : 'plaintext'}
                value={active === SOURCE ? problem.source : fileText(problem.files, active) ?? ''}
                markers={active === SOURCE ? compile?.diagnostics ?? NO_MARKERS : NO_MARKERS}
                prefs={prefs}
                reveal={editor.reveal}
                focusRequest={editor.focus}
                onChange={(text) => (active === SOURCE ? workspace.edit({ source: text }) : workspace.setFile(active, text))}
                onRun={workspace.runCases}
                onDownload={workspace.download}
                onCursor={workspace.setCursor}
              />
            </div>
          </>
        )}
      />

      <StatusBar workspace={workspace} language={isCpp(active) ? standardLabel(problem.std) : 'Plain Text'} />

      <SettingsDialog workspace={workspace} open={settingsOpen} onEditTemplate={() => setTemplateOpen(true)} onClose={() => setSettingsOpen(false)} />
      <TemplateDialog workspace={workspace} open={templateOpen} onClose={() => setTemplateOpen(false)} />
    </div>
  );
}
