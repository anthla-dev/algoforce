import { useEffect, useRef, useState } from 'react';
import { LIMITS } from '../core/limits';
import { FONT_SIZE, type EditorPrefs, type TabSize } from '../core/prefs';
import { DEFAULT_FONT_SIZE } from '../palette';
import type { Checker, Problem } from '../core/types';

const CHECKERS: { id: Checker; label: string }[] = [
  { id: 'tokens', label: 'Tokens (whitespace ignored)' },
  { id: 'tokens_ci', label: 'Tokens, ignore case' },
  { id: 'float', label: 'Numbers with tolerance' },
  { id: 'lines', label: 'Lines, ignore trailing spaces' },
  { id: 'exact', label: 'Exact' },
];

interface NumberFieldProps {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number | 'any';
  unit?: string;
  wide?: boolean;
  onCommit: (value: number) => void;
}

function NumberField({ id, value, min, max, step, unit, wide, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const valid = (n: number) => Number.isFinite(n) && n >= min && n <= max;
  return (
    <span className="field">
      <input
        id={id}
        className={wide ? 'wide' : undefined}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-invalid={!valid(Number(draft)) || draft.trim() === ''}
        onChange={(e) => {
          setDraft(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== '' && valid(n)) onCommit(n);
        }}
        onBlur={() => setDraft(String(value))}
      />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

interface Props {
  open: boolean;
  problem: Problem;
  prefs: EditorPrefs;
  onProblemChange: (patch: Partial<Problem>) => void;
  onPrefsChange: (patch: Partial<EditorPrefs>) => void;
  onEditTemplate: () => void;
  onClose: () => void;
  problemIsDefault: boolean;
  prefsAreDefault: boolean;
  layoutIsDefault: boolean;
  onResetProblem: () => void;
  onResetEditor: () => void;
  onResetLayout: () => void;
}

function GroupHead({ id, title, isDefault, onReset, what }: { id: string; title: string; isDefault: boolean; onReset: () => void; what: string }) {
  return (
    <div className="group-head">
      <h3 id={id}>{title}</h3>
      <button
        type="button"
        className="link-button"
        onClick={onReset}
        disabled={isDefault}
        title={isDefault ? `The ${what} are already the defaults` : `Put the ${what} back to the defaults`}
        aria-label={`Reset the ${what} to the defaults`}
      >
        Reset to defaults
      </button>
    </div>
  );
}

export function SettingsDialog({
  open, problem, prefs, onProblemChange, onPrefsChange, onEditTemplate, onClose,
  problemIsDefault, prefsAreDefault, layoutIsDefault, onResetProblem, onResetEditor, onResetLayout,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="settings"
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="settings-body">
        <header className="settings-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="ghost" onClick={onClose}>Done</button>
        </header>

        <section className="settings-group" aria-labelledby="settings-problem">
          <GroupHead id="settings-problem" title="This problem" isDefault={problemIsDefault} onReset={onResetProblem} what="limits and output check" />
          <p className="settings-note">
            Saved in this browser with your code and cases. Time limit up to {LIMITS.maxTimeMs.toLocaleString()} ms,
            memory limit up to {LIMITS.maxMemoryMb} MB.
          </p>
          <div className="fields">
            <label htmlFor="set-time">Time limit</label>
            <NumberField id="set-time" value={problem.time_limit_ms} min={LIMITS.minTimeMs} max={LIMITS.maxTimeMs} step={100} unit="ms"
              onCommit={(time_limit_ms) => onProblemChange({ time_limit_ms })} />
            <label htmlFor="set-memory">Memory limit</label>
            <NumberField id="set-memory" value={problem.memory_limit_mb} min={LIMITS.minMemoryMb} max={LIMITS.maxMemoryMb} step={16} unit="MB"
              onCommit={(memory_limit_mb) => onProblemChange({ memory_limit_mb })} />
            <label htmlFor="set-compare">Compare output</label>
            <select id="set-compare" value={problem.checker}
              onChange={(e) => onProblemChange({ checker: e.target.value as Checker })}>
              {CHECKERS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
            {problem.checker === 'float' && (
              <>
                <label htmlFor="set-eps">Tolerance</label>
                <NumberField id="set-eps" value={problem.eps} min={0} max={1} step="any" wide
                  onCommit={(eps) => onProblemChange({ eps })} />
              </>
            )}
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-editor">
          <GroupHead id="settings-editor" title="Editor" isDefault={prefsAreDefault} onReset={onResetEditor} what="editor settings" />
          <p className="settings-note">Remembered in this browser. The defaults are VS Code’s.</p>
          <label className="check">
            <input type="checkbox" checked={prefs.autocomplete}
              onChange={(e) => onPrefsChange({ autocomplete: e.target.checked })} />
            Autocomplete suggestions while typing
          </label>
          <label className="check">
            <input type="checkbox" checked={prefs.autoClose}
              onChange={(e) => onPrefsChange({ autoClose: e.target.checked })} />
            Close brackets and quotes automatically
          </label>
          <div className="fields">
            <span className="field-label" id="set-tab-label">Tab size</span>
            <div className="choices" role="radiogroup" aria-labelledby="set-tab-label">
              {([2, 4] as TabSize[]).map((n) => (
                <label key={n}>
                  <input type="radio" name="tab-size" checked={prefs.tabSize === n}
                    onChange={() => onPrefsChange({ tabSize: n })} />
                  {n} spaces
                </label>
              ))}
            </div>
            <label htmlFor="set-font">Font size</label>
            <NumberField id="set-font" value={prefs.fontSize} min={FONT_SIZE.min} max={FONT_SIZE.max} step={1}
              unit={prefs.fontSize === DEFAULT_FONT_SIZE ? 'px, default' : 'px'}
              onCommit={(fontSize) => onPrefsChange({ fontSize })} />
            <span className="field-label">Starting template</span>
            <span className="field">
              <button type="button" className="ghost" onClick={onEditTemplate}>Edit template</button>
              <span className="unit">{prefs.template === null ? 'Default' : 'Custom'}</span>
            </span>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-layout">
          <GroupHead id="settings-layout" title="Layout" isDefault={layoutIsDefault} onReset={onResetLayout} what="panel layout" />
          <p className="settings-note">
            Drag the Test cases, Output and Terminal tabs to move them between the left, right and bottom, or right-click a tab.
            The arrow on each one folds it away.
          </p>
        </section>
      </div>
    </dialog>
  );
}
