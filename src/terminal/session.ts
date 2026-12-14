import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { DataDevice, IDBDevice, Linux } from '@leaningtech/cheerpx';
import type { Problem, Standard } from '../types';
import { BASHRC, MOUNT, WORKDIR, manifest, problemFiles, sizeFile } from './files';

export type TerminalState =
  | { kind: 'off' }
  | { kind: 'starting'; step: string }
  | { kind: 'ready' }
  | { kind: 'failed'; message: string };

export interface Snapshot {
  state: TerminalState;
  diskBusy: boolean;
}

const DISK_URL = 'wss://disks.webvm.io/debian_bookworm_10122026.ext2';
const CACHE_NAME = 'algoforce-linux';
const ENV = ['PATH=/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games', 'HOME=/home/user', 'TERM=xterm-256color', 'USER=user', 'SHELL=/bin/bash', 'EDITOR=vim', 'LANG=en_US.UTF-8', 'LC_ALL=C'];
const FONT = "'JetBrains Mono Variable', ui-monospace, monospace";
const THEME = {
  background: '#16212b',
  foreground: '#d9e2ea',
  cursor: '#e9eef2',
  cursorAccent: '#16212b',
  selectionBackground: '#2f4a63',
  black: '#1d2a36',
  red: '#e5534b',
  green: '#3fb27f',
  yellow: '#d9a441',
  blue: '#8fb8de',
  magenta: '#c76ba6',
  cyan: '#a9d3c5',
  white: '#d9e2ea',
  brightBlack: '#5d7082',
  brightRed: '#f07a73',
  brightGreen: '#6fd0a3',
  brightYellow: '#e9c06b',
  brightBlue: '#b4d0ea',
  brightMagenta: '#dd94c3',
  brightCyan: '#c6e6dc',
  brightWhite: '#f4f7f9',
};

let snapshot: Snapshot = { state: { kind: 'off' }, diskBusy: false };
const listeners = new Set<() => void>();

const publish = (patch: Partial<Snapshot>) => {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((l) => l());
};

export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getSnapshot = () => snapshot;

let host: HTMLDivElement | null = null;
let term: Terminal | null = null;
let fitAddon: FitAddon | null = null;
let data: DataDevice | null = null;
let cache: IDBDevice | null = null;
let linux: Linux | null = null;
const written = new Map<string, string>();
let wanted: Problem | null = null;
let flushing: Promise<void> | null = null;
let syncFailed = false;

export function getHost(): HTMLDivElement {
  if (!host) {
    host = document.createElement('div');
    host.className = 'terminal-host';
  }
  return host;
}

async function write(name: string, text: string) {
  if (!data || written.get(name) === text) return;
  try {
    await data.writeFile(`/${name}`, text);
    written.set(name, text);
  } catch (e) {
    if (!syncFailed) {
      syncFailed = true;
      term?.write(`\r\n\x1b[33m[Couldn't update ${WORKDIR}/${name}: ${e instanceof Error ? e.message : String(e)}]\x1b[0m\r\n`);
    }
  }
}

function flush(): Promise<void> {
  flushing ??= (async () => {
    while (wanted && data) {
      const files = problemFiles(wanted);
      wanted = null;
      for (const [name, text] of files) await write(name, text);
      await write('.files', manifest(files));
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

export function sync(problem: Problem) {
  wanted = problem;
  if (data) void flush();
}

export function fit() {
  if (!term || !fitAddon || !host?.isConnected) return;
  const dims = fitAddon.proposeDimensions();
  if (!dims || !Number.isFinite(dims.cols) || !Number.isFinite(dims.rows) || dims.cols < 2 || dims.rows < 2) return;
  if (dims.cols !== term.cols || dims.rows !== term.rows) term.resize(dims.cols, dims.rows);
  void write('.size', sizeFile(term.cols, term.rows));
}

export function setFontSize(size: number) {
  if (!term || term.options.fontSize === size) return;
  term.options.fontSize = size;
  fit();
}

export const focus = () => term?.focus();

export const clear = () => term?.clear();

export async function reset() {
  await cache?.reset();
  location.reload();
}

async function createTerminal(fontSize: number) {
  const [{ Terminal }, { FitAddon }] = await Promise.all([
    import('@xterm/xterm'),
    import('@xterm/addon-fit'),
    import('@xterm/xterm/css/xterm.css'),
  ]);
  term = new Terminal({ fontFamily: FONT, fontSize, cursorBlink: true, convertEol: true, scrollback: 5000, theme: THEME });
  fitAddon = new FitAddon();
  term.loadAddon(fitAddon);
  term.attachCustomKeyEventHandler((e) => !(e.ctrlKey && e.code === 'Backquote'));
  term.open(getHost());
  fit();
}

function welcome(std: Standard) {
  if (!term) return;
  const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
  term.write('\x1b[2J\x1b[H');
  term.writeln('Debian Linux, running inside this tab. Nothing is sent to a server.');
  term.writeln(dim(`${WORKDIR} holds main.cpp and your cases as 1.in, 1.ans, ...`));
  term.writeln(dim('They follow the editor and are read-only here. Files you make yourself are kept.'));
  term.writeln(dim(`Try: g++ -std=${std} -O2 main.cpp -o main && ./main < 1.in`));
  term.writeln('');
}

async function shell(cx: Linux) {
  let quickExits = 0;
  for (;;) {
    const started = performance.now();
    await cx.run('/bin/bash', ['--rcfile', `${MOUNT}/.bashrc`, '-i'], { env: ENV, cwd: '/home/user', uid: 1000, gid: 1000 });
    quickExits = performance.now() - started < 2000 ? quickExits + 1 : 0;
    if (quickExits >= 3) throw new Error('the shell keeps exiting as soon as it starts');
    term?.write('\r\n\x1b[2m[The shell exited. Starting a new one.]\x1b[0m\r\n');
  }
}

type Mounts = NonNullable<NonNullable<Parameters<typeof Linux.create>[0]>['mounts']>;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function start(problem: Problem, fontSize: number) {
  const { kind } = snapshot.state;
  if (kind === 'starting' || kind === 'ready') return;
  if (linux) {
    location.reload();
    return;
  }
  wanted = problem;
  try {
    publish({ state: { kind: 'starting', step: 'Loading the terminal' } });
    if (!window.crossOriginIsolated) {
      throw new Error('this page isn’t cross-origin isolated, which the Linux engine needs. Reload the page; if that doesn’t help, the site is missing its COOP and COEP headers.');
    }
    if (!term) await createTerminal(fontSize);
    publish({ state: { kind: 'starting', step: 'Downloading the Linux engine' } });
    const CheerpX = await import('@leaningtech/cheerpx');
    publish({ state: { kind: 'starting', step: 'Connecting to the Linux disk' } });
    const disk = await CheerpX.CloudDevice.create(DISK_URL)
      .catch(() => CheerpX.CloudDevice.create(DISK_URL.replace(/^wss:/, 'https:')));
    cache = await CheerpX.IDBDevice.create(CACHE_NAME);
    const overlay = await CheerpX.OverlayDevice.create(disk, cache);
    data = await CheerpX.DataDevice.create();
    await write('.bashrc', BASHRC);
    fit();
    await flush();
    publish({ state: { kind: 'starting', step: 'Booting Linux' } });
    const mounts = [
      { type: 'ext2', path: '/', dev: overlay },
      { type: 'dir', path: MOUNT, dev: data },
      { type: 'devs', path: '/dev' },
      { type: 'devpts', path: '/dev/pts' },
      { type: 'proc', path: '/proc' },
      { type: 'sys', path: '/sys' },
    ];
    const cx = await CheerpX.Linux.create({ mounts: mounts as unknown as Mounts });
    linux = cx;
    cx.registerCallback('diskActivity', (s) => publish({ diskBusy: s !== 'ready' }));
    const t = term!;
    const send = cx.setCustomConsole((buf, vt) => {
      if (vt === 1) t.write(new Uint8Array(buf));
    }, t.cols, t.rows);
    t.onData((s) => {
      for (let i = 0; i < s.length; i++) send(s.charCodeAt(i));
    });
    welcome(problem.std);
    publish({ state: { kind: 'ready' } });
    t.focus();
    shell(cx).catch((e) => publish({ state: { kind: 'failed', message: message(e) } }));
  } catch (e) {
    publish({ state: { kind: 'failed', message: message(e) } });
  }
}
