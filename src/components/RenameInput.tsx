import { useEffect, useRef, useState } from 'react';

interface Props {
  initial: string;
  check: (name: string) => string | null;
  onCommit: (name: string) => void;
  onCancel: () => void;
  label: string;
}

/** VS Code's inline rename box: Enter keeps the name, Escape or clicking away with a bad name cancels. */
export function RenameInput({ initial, check, onCommit, onCancel, label }: Props) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const problem = check(value.trim());

  useEffect(() => {
    const el = ref.current!;
    el.focus();
    const dot = initial.lastIndexOf('.');
    el.setSelectionRange(0, dot > 0 ? dot : initial.length);
  }, [initial]);

  const finish = (keep: boolean) => {
    if (done.current) return;
    if (keep && problem) return;
    done.current = true;
    if (keep && value.trim() !== initial) onCommit(value.trim());
    else onCancel();
  };

  return (
    <span className="rename" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <input
        ref={ref}
        className="rename-input"
        value={value}
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        spellCheck={false}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(true);
          else if (e.key === 'Escape') finish(false);
        }}
        onBlur={() => finish(!problem)}
      />
      {problem && <span className="rename-error" role="alert">{problem}</span>}
    </span>
  );
}
