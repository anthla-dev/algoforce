import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { MONO_FONT } from '../../services/platform';
import { Shell } from '../../services/shell';
import type { Workspace } from '../../services/workspace';
import { cssColor } from './css';

const ANSI = {
  black: '#000000',
  red: '#CD3131',
  green: '#0DBC79',
  yellow: '#E5E510',
  blue: '#2472C8',
  magenta: '#BC3FBC',
  cyan: '#11A8CD',
  white: '#E5E5E5',
  brightBlack: '#666666',
  brightRed: '#F14C4C',
  brightGreen: '#23D18B',
  brightYellow: '#F5F543',
  brightBlue: '#3B8EEA',
  brightMagenta: '#D670D6',
  brightCyan: '#29B8DB',
  brightWhite: '#E5E5E5',
};

const terminalTheme = () => ({
  background: cssColor('--window'),
  foreground: '#CCCCCC',
  cursor: cssColor('--fg'),
  cursorAccent: cssColor('--window'),
  selectionBackground: '#3994BC33',
  scrollbarSliderBackground: cssColor('--scrollbar'),
  scrollbarSliderHoverBackground: cssColor('--scrollbar-hover'),
  scrollbarSliderActiveBackground: cssColor('--scrollbar-active'),
  ...ANSI,
});

let host: HTMLDivElement | null = null;
let term: Terminal | null = null;
let fitAddon: FitAddon | null = null;
let shell: Shell | null = null;
let starting: Promise<void> | null = null;

export function getHost(): HTMLDivElement {
  if (!host) {
    host = document.createElement('div');
    host.className = 'terminal-host';
  }
  return host;
}

function openWebLink(uri: string) {
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
  if (!confirm(`Open ${url.href} in a new tab?\n\nA program printed this link, so check it's one you trust.`)) return;
  window.open(url.href, '_blank', 'noopener,noreferrer');
}

function clipboardKeys(t: Terminal, e: KeyboardEvent): boolean {
  if (e.ctrlKey && e.code === 'Backquote') return false;
  const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
  if (ctrl && e.code === 'KeyV') return false;
  if (e.shiftKey && !e.ctrlKey && e.code === 'Insert') return false;
  if (ctrl && !e.shiftKey && (e.code === 'KeyC' || e.code === 'Insert') && t.hasSelection()) return false;
  if (ctrl && e.shiftKey && e.code === 'KeyC') {
    if (e.type === 'keydown') {
      e.preventDefault();
      if (t.hasSelection()) void navigator.clipboard?.writeText(t.getSelection()).catch(() => undefined);
    }
    return false;
  }
  return true;
}

export function start(workspace: Workspace): Promise<void> {
  starting ??= (async () => {
    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ]);
    const t = new Terminal({
      fontFamily: MONO_FONT,
      fontSize: workspace.prefs.get().fontSize,
      lineHeight: 1,
      cursorBlink: false,
      cursorStyle: 'block',
      cursorInactiveStyle: 'outline',
      minimumContrastRatio: 4.5,
      convertEol: true,
      scrollback: 5000,
      theme: terminalTheme(),
      linkHandler: { activate: (_e, uri) => openWebLink(uri), allowNonHttpProtocols: false },
    });
    fitAddon = new FitAddon();
    t.loadAddon(fitAddon);
    t.attachCustomKeyEventHandler((e) => clipboardKeys(t, e));
    t.open(getHost());
    term = t;
    fit();
    const s = new Shell({
      ...workspace.terminal,
      write: (text) => t.write(text),
      cols: () => t.cols,
      clearScreen: () => t.write('\x1b[2J\x1b[3J\x1b[H'),
    });
    shell = s;
    workspace.generation.subscribe(() => s.newProblem());
    workspace.views.subscribe(() => {
      if (!workspace.views.get().terminal) s.stop();
    });
    t.onData((data) => s.receive(data));
    s.start();
  })();
  return starting;
}

export function fit() {
  if (!term || !fitAddon || !host?.isConnected || host.clientWidth === 0 || host.clientHeight === 0) return;
  const dims = fitAddon.proposeDimensions();
  if (!dims || !Number.isFinite(dims.cols) || !Number.isFinite(dims.rows) || dims.cols < 2 || dims.rows < 2) return;
  if (dims.cols !== term.cols || dims.rows !== term.rows) term.resize(dims.cols, dims.rows);
}

export function setFontSize(size: number) {
  if (!term || term.options.fontSize === size) return;
  term.options.fontSize = size;
  fit();
}

export const focus = () => term?.focus();

export const clear = () => {
  shell?.clear();
  term?.focus();
};

export function show(workspace: Workspace) {
  void start(workspace).then(() => requestAnimationFrame(() => {
    fit();
    focus();
  }));
}
