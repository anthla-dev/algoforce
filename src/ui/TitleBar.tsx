import { downloadName } from '../core/files';
import { STANDARDS, isFresh, isStandard } from '../core/problem';
import { startingCode } from '../core/prefs';
import { CLANG } from '../core/toolchain';
import { MOD_KEY } from '../services/platform';
import type { SaveStatus } from '../services/storage';
import type { Workspace } from '../services/workspace';
import { useStore } from './hooks/useStore';
import { Icon } from './Icon';

const NOT_SAVED: Record<Exclude<SaveStatus, 'saved'>, { label: string; detail: string }> = {
  unavailable: {
    label: 'Not saved: browser storage is off',
    detail: 'This browser won’t let the site store data, so a reload starts over. Download your code before you leave.',
  },
  full: {
    label: 'Not saved: browser storage is full',
    detail: 'Your latest changes are too big to store. Shorten large test cases or free up space, and download your code before you leave.',
  },
  failed: {
    label: 'Not saved',
    detail: 'Your latest changes couldn’t be stored, so a reload might lose them. The next change tries again. Download your code to be safe.',
  },
};

export function TitleBar({ workspace, onSettings }: { workspace: Workspace; onSettings: () => void }) {
  const problem = useStore(workspace.problem);
  const saveStatus = useStore(workspace.saveStatus);

  const newProblem = () => {
    const unchanged = isFresh(workspace.problem.get(), startingCode(workspace.prefs.get()));
    if (!unchanged && !confirm('Start a new problem? This clears your code, test cases and settings for this problem.')) return;
    workspace.newProblem();
  };

  return (
    <header className="titlebar">
      <div className="title-group">
        <button type="button" className="tb-button" onClick={newProblem} title="Start a new problem">
          <Icon name="new-file" />New problem
        </button>
        <select
          className="std"
          aria-label="C++ standard"
          title={`Compiled by ${CLANG} in your browser`}
          value={problem.std}
          onChange={(e) => isStandard(e.target.value) && workspace.edit({ std: e.target.value })}
        >
          {STANDARDS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <input
          className="name"
          aria-label="Problem name"
          placeholder="Untitled problem"
          value={problem.name}
          onChange={(e) => workspace.edit({ name: e.target.value })}
        />
        {saveStatus !== 'saved' && (
          <span className="save-warning" role="status" title={NOT_SAVED[saveStatus].detail}>
            <Icon name="warning" />{NOT_SAVED[saveStatus].label}
          </span>
        )}
      </div>

      <div className="title-group">
        <button type="button" className="tb-button" onClick={workspace.download} title={`Downloads ${downloadName(problem.name)} (${MOD_KEY}+S)`}>
          <Icon name="desktop-download" />Download .cpp
        </button>
        <button type="button" className="tb-button" onClick={onSettings}>
          <Icon name="gear" />Settings
        </button>
      </div>
    </header>
  );
}
