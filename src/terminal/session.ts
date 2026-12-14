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
    });
    fitAddon = new FitAddon();
    t.loadAddon(fitAddon);
    t.attachCustomKeyEventHandler((e) => !(e.ctrlKey && e.code === 'Backquote'));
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
