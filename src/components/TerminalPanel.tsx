import { useEffect, useRef, useSyncExternalStore } from 'react';
import { TERMINAL_MIN_HEIGHT, type Layout } from '../layout';
import * as session from '../terminal/session';
import { WORKDIR } from '../terminal/files';
import type { Problem } from '../types';

interface Props {
  problem: Problem;
  fontSize: number;
  layout: Layout;
  maxHeight: () => number;
  onLayout: (patch: Partial<Layout>) => void;
}

const TOGGLE_KEY = 'Ctrl+`';

function statusText({ state, diskBusy }: session.Snapshot) {
  switch (state.kind) {
    case 'off': return 'Linux in your browser';
    case 'starting': return `${state.step}…`;
    case 'ready': return diskBusy ? 'Loading files from the Linux disk…' : 'Debian · bash';
    case 'failed': return 'Couldn’t start';
  }
}

export function TerminalPanel({ problem, fontSize, layout, maxHeight, onLayout }: Props) {
  const snap = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const bodyRef = useRef<HTMLDivElement>(null);
  const problemRef = useRef(problem);
  problemRef.current = problem;
  const fontRef = useRef(fontSize);
  fontRef.current = fontSize;
  const { kind } = snap.state;
  const open = layout.terminalOpen;

  useEffect(() => {
    const host = session.getHost();
    bodyRef.current!.appendChild(host);
    const observer = new ResizeObserver(() => session.fit());
    observer.observe(bodyRef.current!);
    session.fit();
    return () => {
      observer.disconnect();
      host.remove();
    };
  }, []);

  useEffect(() => {
    if (kind !== 'starting' && kind !== 'ready') return;
    const timer = setTimeout(() => session.sync(problem), 300);
    return () => clearTimeout(timer);
  }, [problem, kind]);

  useEffect(() => session.setFontSize(fontSize), [fontSize]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => session.fit());
  }, [open]);

  const begin = () => {
    onLayout({ terminalAutoStart: true });
    void session.start(problemRef.current, fontRef.current);
  };

  useEffect(() => {
    if (open && layout.terminalAutoStart && session.getSnapshot().state.kind === 'off') {
      void session.start(problemRef.current, fontRef.current);
    }
  }, [open, layout.terminalAutoStart]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = layout.terminalHeight;
    const move = (ev: PointerEvent) => {
      const next = startHeight + (startY - ev.clientY);
      onLayout({ terminalHeight: Math.round(Math.max(TERMINAL_MIN_HEIGHT, Math.min(maxHeight(), next))) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const reset = () => {
    if (confirm(`Reset Linux? This deletes everything you saved in the terminal, such as files you made in ${WORKDIR}, and reloads the page. Your code and cases in the editor are kept.`)) {
      void session.reset();
    }
  };

  return (
    <section className={`terminal${open ? '' : ' collapsed'}`} style={open ? { height: layout.terminalHeight } : undefined} aria-label="Terminal">
      {open && (
        <div className="terminal-resize" onPointerDown={startDrag} role="separator" aria-orientation="horizontal" aria-label="Resize the terminal" />
      )}
      <header className="terminal-head">
        <button
          type="button"
          className="terminal-toggle"
          aria-expanded={open}
          title={`${open ? 'Hide' : 'Show'} the terminal (${TOGGLE_KEY})`}
          onClick={() => onLayout({ terminalOpen: !open })}
        >
          <span className="chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
          Terminal
        </button>
        <span className={`terminal-status${kind === 'failed' ? ' failed' : ''}`}>{statusText(snap)}</span>
        <span className="terminal-actions">
          {kind === 'ready' && (
            <button type="button" className="ghost small" onClick={() => { session.clear(); session.focus(); }}>Clear</button>
          )}
          {kind === 'ready' && (
            <button type="button" className="ghost small" onClick={reset} title="Delete the terminal's saved files and start Linux fresh">Reset Linux</button>
          )}
        </span>
      </header>
      <div className="terminal-body" ref={bodyRef} hidden={!open}>
        {kind === 'off' && (
          <div className="terminal-intro">
            <p>
              A real Linux shell with <code>bash</code> and <code>g++</code>, running inside this tab. Nothing is sent to a server.
              Your code and cases show up in <code>{WORKDIR}</code> as <code>main.cpp</code>, <code>1.in</code>, <code>1.ans</code> and so on.
            </p>
            <p className="muted">The first start downloads Linux and can take a minute. Later starts reuse what this browser saved.</p>
            <button type="button" className="run" onClick={begin}>Start terminal</button>
          </div>
        )}
        {kind === 'failed' && snap.state.kind === 'failed' && (
          <div className="terminal-intro failed" role="alert">
            <p>Linux couldn’t start: {snap.state.message}</p>
            <p className="muted">
              Linux downloads from <code>cxrtnc.leaningtech.com</code> and <code>disks.webvm.io</code>. Check your connection, and that an
              ad blocker or your network isn’t blocking them.
            </p>
            <button type="button" className="ghost" onClick={begin}>Try again</button>
          </div>
        )}
      </div>
    </section>
  );
}
