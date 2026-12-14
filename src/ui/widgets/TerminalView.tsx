import { useEffect, useEffectEvent, useRef } from 'react';
import type { Workspace } from '../../services/workspace';
import * as session from './terminal-session';

interface Props {
  workspace: Workspace;
  visible: boolean;
  fontSize: number;
}

export function TerminalView({ workspace, visible, fontSize }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useEffectEvent(() => {
    void session.start(workspace).then(() => requestAnimationFrame(() => session.fit()));
  });

  useEffect(() => {
    const el = ref.current!;
    const host = session.getHost();
    el.appendChild(host);
    const observer = new ResizeObserver(() => session.fit());
    observer.observe(el);
    return () => {
      observer.disconnect();
      if (host.parentElement === el) host.remove();
    };
  }, []);

  useEffect(() => {
    if (visible) start();
  }, [visible]);

  useEffect(() => session.setFontSize(fontSize), [fontSize]);

  return <div className="terminal-wrap" ref={ref} />;
}
