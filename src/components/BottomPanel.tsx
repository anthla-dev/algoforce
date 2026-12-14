import { useEffect, useRef } from 'react';
import { PANEL_MIN_HEIGHT, type Layout, type PanelTab } from '../layout';
import * as session from '../terminal/session';
import type { CompileEvent } from '../types';

interface Props {
  compile: CompileEvent | null;
  onJump: (line: number) => void;
  layout: Layout;
  onLayout: (patch: Partial<Layout>) => void;
  maxHeight: () => number;
  fontSize: number;
  bridge: session.Bridge;
  focusNonce: number;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function BottomPanel({ compile, onJump, layout, onLayout, maxHeight, fontSize, bridge, focusNonce }: Props) {
  const termRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const fontRef = useRef(fontSize);
  fontRef.current = fontSize;
  const { panelOpen: open, panelTab: tab, panelHeight: height } = layout;
  const showTerminal = open && tab === 'terminal';

  const errors = compile?.diagnostics.filter((d) => d.severity === 'error').length ?? 0;
  const warnings = compile?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0;

  useEffect(() => {
    const el = termRef.current!;
    el.appendChild(session.getHost());
    const observer = new ResizeObserver(() => session.fit());
    observer.observe(el);
    return () => {
      observer.disconnect();
      session.getHost().remove();
    };
  }, []);

  useEffect(() => {
    if (!showTerminal) return;
    void session.start(bridgeRef.current, fontRef.current).then(() => requestAnimationFrame(() => session.fit()));
  }, [showTerminal]);

  useEffect(() => {
    if (!focusNonce) return;
    void session.start(bridgeRef.current, fontRef.current).then(() => requestAnimationFrame(() => {
      session.fit();
      session.focus();
    }));
  }, [focusNonce]);

  useEffect(() => session.setFontSize(fontSize), [fontSize]);

  const select = (next: PanelTab) => {
    onLayout({ panelTab: next, panelOpen: true });
    if (next === 'terminal') {
      void session.start(bridgeRef.current, fontRef.current).then(() => requestAnimationFrame(() => session.focus()));
    }
  };

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = height;
    const move = (ev: PointerEvent) => {
      const next = startHeight + (startY - ev.clientY);
      onLayout({ panelHeight: Math.round(Math.max(PANEL_MIN_HEIGHT, Math.min(maxHeight(), next))) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <section className={`panel${open ? '' : ' collapsed'}`} style={open ? { height } : undefined}>
      {open && <div className="panel-resize" onPointerDown={startDrag} role="separator" aria-orientation="horizontal" aria-label="Resize the panel" />}
      <header className="panel-head">
        <div className="panel-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="panel-tab"
            aria-selected={open && tab === 'output'}
            onClick={() => select('output')}
          >
            Output
            {errors + warnings > 0 && (
              <span className={`panel-count ${errors ? 'error' : 'warning'}`} aria-label={plural(errors + warnings, errors ? 'problem' : 'warning')}>
                {errors + warnings}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            className="panel-tab"
            aria-selected={showTerminal}
            onClick={() => select('terminal')}
          >
            Terminal
          </button>
        </div>
        <div className="panel-actions">
          {showTerminal && (
            <button type="button" className="panel-action" onClick={session.clear} title="Clear the terminal">Clear</button>
          )}
          <button
            type="button"
            className="panel-action chevron"
            onClick={() => onLayout({ panelOpen: !open })}
            title={`${open ? 'Hide' : 'Show'} the panel (Ctrl+\`)`}
            aria-label={open ? 'Hide the panel' : 'Show the panel'}
          >
            {open ? '⌄' : '⌃'}
          </button>
        </div>
      </header>
      <div className="panel-body" hidden={!open}>
        <div className="panel-output" role="tabpanel" aria-label="Output" hidden={tab !== 'output'}>
          {!compile && <p className="panel-empty">Press Run, and compiler warnings and errors show up here.</p>}
          {compile && (
            <>
              <p className={`output-summary${compile.ok ? '' : ' failed'}`}>
                {compile.ok ? (compile.cached ? 'Cached build' : `Built in ${compile.time_ms} ms`) : `Compilation failed${compile.reason ? `: ${compile.reason}` : ''}`}
                {errors > 0 && ` · ${plural(errors, 'error')}`}
                {warnings > 0 && ` · ${plural(warnings, 'warning')}`}
                {compile.ok && !compile.output && ' · no warnings'}
              </p>
              {compile.diagnostics.length > 0 && (
                <ul className="diags">
                  {compile.diagnostics.map((d, i) => (
                    <li key={i} className={d.severity}>
                      <button type="button" onClick={() => onJump(d.line)}>Line {d.line}</button>
                      <span>{d.message}</span>
                    </li>
                  ))}
                </ul>
              )}
              {compile.output && <pre>{compile.output}</pre>}
            </>
          )}
        </div>
        <div className="panel-terminal" role="tabpanel" aria-label="Terminal" ref={termRef} hidden={tab !== 'terminal'} />
      </div>
    </section>
  );
}
