import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { MONO_FONT, TERMINAL_THEME } from '../palette';
import { Shell, type ShellHost } from './shell';

export type Bridge = Omit<ShellHost, 'write' | 'cols' | 'clearScreen'>;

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

// Copy and paste the way VS Code's terminal does on Windows and Linux. xterm.js would otherwise send Ctrl+V and Ctrl+C
// to the program as control characters. Returning false lets the browser copy or paste, and xterm.js picks that up.
function clipboardKeys(t: Terminal, e: KeyboardEvent): boolean {
  if (e.ctrlKey && e.code === 'Backquote') return false;
  const ctrl = e.ctrlKey && !e.altKey && !e.metaKey;
  if (ctrl && e.code === 'KeyV') return false;
  if (e.shiftKey && !e.ctrlKey && e.code === 'Insert') return false;
  if (ctrl && !e.shiftKey && (e.code === 'KeyC' || e.code === 'Insert') && t.hasSelection()) return false;
  if (ctrl && e.shiftKey && e.code === 'KeyC') {
    // Chrome opens its developer tools on Ctrl+Shift+C, so copy by hand instead.
    if (e.type === 'keydown') {
      e.preventDefault();
      if (t.hasSelection()) void navigator.clipboard?.writeText(t.getSelection()).catch(() => undefined);
    }
    return false;
  }
  return true;
}

export function start(bridge: Bridge, fontSize: number): Promise<void> {
  starting ??= (async () => {
    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ]);
    // VS Code's terminal defaults: the editor's font, no blinking, a block cursor and a 4.5 minimum contrast ratio.
    const t = new Terminal({
      fontFamily: MONO_FONT,
      fontSize,
      lineHeight: 1,
      cursorBlink: false,
      cursorStyle: 'block',
      cursorInactiveStyle: 'outline',
      minimumContrastRatio: 4.5,
      convertEol: true,
      scrollback: 5000,
      theme: TERMINAL_THEME,
      // A program can print an OSC 8 hyperlink. xterm.js's default opens any address, javascript: included, in a
      // window that shares this site's storage. Only open web links, in a window with no link back to this page.
      linkHandler: { activate: (_e, uri) => openWebLink(uri), allowNonHttpProtocols: false },
    });
    fitAddon = new FitAddon();
    t.loadAddon(fitAddon);
    t.attachCustomKeyEventHandler((e) => clipboardKeys(t, e));
    t.open(getHost());
    term = t;
    fit();
    shell = new Shell({
      ...bridge,
      write: (text) => t.write(text),
      cols: () => t.cols,
      clearScreen: () => t.write('\x1b[2J\x1b[3J\x1b[H'),
    });
    t.onData((data) => shell!.receive(data));
    shell.start();
  })();
  return starting;
}

export function fit() {
  if (!term || !fitAddon || !host?.isConnected) return;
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

export const forgetPrograms = () => shell?.forgetPrograms();
