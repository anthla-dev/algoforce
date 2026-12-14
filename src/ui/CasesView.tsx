import { useRef } from 'react';
import { flushSync } from 'react-dom';
import { LIMITS } from '../core/limits';
import { isBusy } from '../core/run';
import { MOD_KEY } from '../services/platform';
import type { Workspace } from '../services/workspace';
import { CaseCard } from './CaseCard';
import { useStore } from './hooks/useStore';
import { Icon } from './Icon';
import { VerdictStrip } from './VerdictStrip';

export function useAddCase(workspace: Workspace) {
  const cards = useRef<Record<string, HTMLElement | null>>({});
  const add = () => {
    let id = '';
    flushSync(() => {
      id = workspace.addCase();
    });
    cards.current[id]?.scrollIntoView({ block: 'nearest' });
  };
  return { cards, add };
}

export function CasesView({ workspace, cards, onAdd }: { workspace: Workspace; cards: ReturnType<typeof useAddCase>['cards']; onAdd: () => void }) {
  const problem = useStore(workspace.problem);
  const run = useStore(workspace.run);
  const full = problem.tests.length >= LIMITS.maxCases;
  return (
    <>
      <div className="cases-toolbar">
        {isBusy(run) ? (
          <button type="button" className="run stop" onClick={workspace.stop}><Icon name="debug-stop" />Stop</button>
        ) : (
          <button type="button" className="run" onClick={() => workspace.runCases('all')} title={`${MOD_KEY}+Enter`}>
            <Icon name="play" />Run all cases
          </button>
        )}
        <span className="toolbar-hint">{MOD_KEY}+Enter</span>
      </div>
      <VerdictStrip run={run} tests={problem.tests} std={problem.std} />
      <div className="cases">
        {problem.tests.map((t, i) => (
          <CaseCard
            key={t.id}
            ref={(el) => { cards.current[t.id] = el; }}
            index={i}
            test={t}
            state={run.cases[t.id]}
            canRemove={problem.tests.length > 1}
            onChange={(patch) => workspace.updateCase(t.id, patch)}
            onRemove={() => workspace.removeCase(t.id)}
            onRun={() => workspace.runCases({ caseId: t.id })}
            onUseOutput={() => workspace.useOutputAsExpected(t.id)}
          />
        ))}
        <div className="cases-foot">
          <button
            type="button"
            className="ghost"
            onClick={onAdd}
            disabled={full}
            title={full ? `A problem can have at most ${LIMITS.maxCases} cases` : undefined}
          >
            Add case
          </button>
        </div>
      </div>
    </>
  );
}
