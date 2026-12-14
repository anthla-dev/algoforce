import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { Shell, type ShellHost } from './shell';

export type Bridge = Omit<ShellHost, 'write' | 'cols' | 'clearScreen'>;

const FONT = "'JetBrains Mono Variable', ui-monospace, monospace";
const THEME = {
  background: '#16212b',
  foreground: '#d9e2ea',
  cursor: '#e9eef2',
  cursorAccent: '#16212b',
  selectionBackground: '#2f4a63',
  black: '#1d2a36',
  red: '#f07a73',
  green: '#6fd0a3',
  yellow: '#e9c06b',
  blue: '#8fb8de',
  magenta: '#dd94c3',
  cyan: '#a9d3c5',
  white: '#d9e2ea',
  brightBlack: '#5d7082',
  brightRed: '#f59a94',
  brightGreen: '#8fe0b9',
  brightYellow: '#f0d08c',
  brightBlue: '#b4d0ea',
  brightMagenta: '#e8b0d4',
  brightCyan: '#c6e6dc',
  brightWhite: '#f4f7f9',
};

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
    const t = new Terminal({ fontFamily: FONT, fontSize, cursorBlink: true, convertEol: true, scrollback: 5000, theme: THEME });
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
