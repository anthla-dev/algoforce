import { useEffect, useRef } from 'react';
import * as session from '../terminal/session';

interface Props {
  visible: boolean;
  fontSize: number;
  bridge: session.Bridge;
}

/** Holds the one terminal. Moving the view to another area moves the same terminal, so nothing typed is lost. */
export function TerminalView({ visible, fontSize, bridge }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;
  const fontRef = useRef(fontSize);
  fontRef.current = fontSize;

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
    if (!visible) return;
    void session.start(bridgeRef.current, fontRef.current).then(() => requestAnimationFrame(() => session.fit()));
  }, [visible]);

  useEffect(() => session.setFontSize(fontSize), [fontSize]);

  return <div className="terminal-wrap" ref={ref} />;
}
