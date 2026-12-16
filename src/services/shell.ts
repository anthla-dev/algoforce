import type { Files } from '../core/files';
import {
  BASHRC, BASH_ARGS, CHEERPX_URL, DISK_FALLBACK_URL, DISK_URL, ENV, HOME, LINUX_CACHE, LIST, MOUNT, SIZE, USER_ID,
  bashrc, editorFiles, fileList, sizeLine, versioned,
} from '../core/linux';
import { LOCAL_KEYS, readLocal, writeLocal } from './storage';

export interface ShellHost {
  write: (data: string | Uint8Array) => void;
  size: () => { cols: number; rows: number };
  source: () => string;
  files: () => Files;
  onChange: (listener: () => void) => () => void;
}

export interface LinuxPlatform {
  load: () => Promise<unknown>;
  isolated: () => boolean;
  onBlocked: (report: (url: string, directive: string) => void) => void;
  startedBefore: () => boolean;
  rememberStart: () => void;
}

interface BlockDevice {
  readonly kind?: 'block';
}

interface DataDevice {
  writeFile: (path: string, data: string | Uint8Array) => Promise<void>;
}

type Mount =
  | { type: 'ext2'; path: string; dev: BlockDevice }
  | { type: 'dir'; path: string; dev: DataDevice }
  | { type: 'devs' | 'devpts' | 'proc' | 'sys'; path: string };

interface Linux {
  run: (file: string, args: string[], options: { env: string[]; cwd: string; uid: number; gid: number }) => Promise<{ status: number }>;
  setCustomConsole: (write: (buffer: Uint8Array, vt: number) => void, cols: number, rows: number) => (key: number) => void;
}

interface CheerpX {
  CloudDevice: { create: (url: string) => Promise<BlockDevice> };
  IDBDevice: { create: (name: string) => Promise<BlockDevice> };
  OverlayDevice: { create: (disk: BlockDevice, cache: BlockDevice) => Promise<BlockDevice> };
  DataDevice: { create: () => Promise<DataDevice> };
  Linux: { create: (options: { mounts: Mount[] }) => Promise<Linux> };
}

const QUICK_EXIT_MS = 2000;
const QUICK_EXITS = 3;

const browserPlatform: LinuxPlatform = {
  load: () => import(CHEERPX_URL),
  isolated: () => globalThis.crossOriginIsolated === true,
  onBlocked: (report) => window.addEventListener('securitypolicyviolation', (e) => report(e.blockedURI, e.effectiveDirective)),
  startedBefore: () => readLocal(LOCAL_KEYS.linux) === true,
  rememberStart: () => writeLocal(LOCAL_KEYS.linux, true),
};

const printable = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]/g, '');
const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;
const red = (text: string) => `\x1b[31m${text}\x1b[0m`;
const messageOf = (err: unknown) => printable(err instanceof Error ? err.message : String(err));

export class Shell {
  private data: DataDevice | null = null;
  private send: ((key: number) => void) | null = null;
  private written = new Map<string, { text: string; version: number }>();
  private size = '';
  private typed = '';
  private dirty = true;
  private flushing: Promise<void> | null = null;
  private started = false;
  private waiting = false;
  private blocked = new Set<string>();

  constructor(private host: ShellHost, private platform: LinuxPlatform = browserPlatform) {}

  start() {
    if (this.started) return;
    this.started = true;
    this.platform.onBlocked((url, directive) => this.reportBlocked(url, directive));
    this.host.onChange(() => {
      this.dirty = true;
    });
    if (this.platform.startedBefore()) {
      void this.boot();
    } else {
      this.waiting = true;
      this.host.write(dim('Press Enter to start Debian Linux, downloaded from Leaning Technologies.'));
    }
  }

  receive(data: string) {
    if (this.waiting) {
      if (!/[\r\n]/.test(data)) return;
      this.waiting = false;
      this.platform.rememberStart();
      void this.boot();
      return;
    }
    if (!this.send) return;
    this.typed += data;
    void this.flush().then(() => this.type());
  }

  resize() {
    const { cols, rows } = this.host.size();
    this.size = sizeLine(cols, rows);
    this.dirty = true;
    void this.flush();
  }

  private type() {
    const data = this.typed;
    this.typed = '';
    if (!this.send) return;
    for (let i = 0; i < data.length; i++) this.send(data.charCodeAt(i));
  }

  private status(text: string) {
    this.host.write(`\r\x1b[K${dim(text)}`);
  }

  private reportBlocked(url: string, directive: string) {
    const key = `${directive} ${url}`;
    if (this.blocked.has(key)) return;
    this.blocked.add(key);
    this.host.write(`\r\n${red(`The site's security policy blocked ${printable(url) || 'a resource'} (${printable(directive)}).`)}\r\n`);
  }

  private async write(data: DataDevice, name: string, text: string) {
    const last = this.written.get(name);
    if (last?.text === text) return versioned(name, last.version);
    const version = (last?.version ?? 0) + 1;
    await data.writeFile(`/${versioned(name, version)}`, text);
    this.written.set(name, { text, version });
    return versioned(name, version);
  }

  private flush(): Promise<void> {
    this.flushing ??= (async () => {
      while (this.dirty && this.data) {
        const data = this.data;
        this.dirty = false;
        await this.write(data, SIZE, this.size);
        const files = editorFiles(this.host.source(), this.host.files());
        const entries: string[] = [];
        for (const [name, text] of files) entries.push(await this.write(data, name, text));
        await this.write(data, LIST, fileList(entries));
      }
    })().catch((err: unknown) => {
      this.host.write(`\r\n${red(`Couldn't update the editor's files in Linux: ${messageOf(err)}`)}\r\n`);
    }).finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async boot() {
    try {
      if (!this.platform.isolated()) {
        throw new Error('this page isn’t cross-origin isolated, which Linux needs. Reload the page; if that doesn’t help, the site is missing its COOP and COEP headers.');
      }
      this.status('Loading the Linux engine…');
      const cx = await this.platform.load().catch(() => {
        throw new Error('couldn’t load the Linux engine from cxrtnc.leaningtech.com. Check your connection, or whether something blocks that site.');
      }) as CheerpX;
      this.status('Connecting to the Linux disk…');
      const disk = await cx.CloudDevice.create(DISK_URL).catch(() => cx.CloudDevice.create(DISK_FALLBACK_URL));
      const overlay = await cx.OverlayDevice.create(disk, await cx.IDBDevice.create(LINUX_CACHE));
      this.data = await cx.DataDevice.create();
      await this.data.writeFile(`/${BASHRC}`, bashrc());
      this.resize();
      await this.flush();
      this.status('Starting Linux…');
      const linux = await cx.Linux.create({
        mounts: [
          { type: 'ext2', path: '/', dev: overlay },
          { type: 'dir', path: MOUNT, dev: this.data },
          { type: 'devs', path: '/dev' },
          { type: 'devpts', path: '/dev/pts' },
          { type: 'proc', path: '/proc' },
          { type: 'sys', path: '/sys' },
        ],
      });
      const { cols, rows } = this.host.size();
      this.send = linux.setCustomConsole((buffer, vt) => {
        if (vt === 1) this.host.write(new Uint8Array(buffer));
      }, cols, rows);
      this.status('');
      await this.bash(linux);
    } catch (err) {
      this.send = null;
      this.host.write(`\r\x1b[K${red(`Linux couldn't start: ${messageOf(err)}`)}\r\n`);
    }
  }

  private async bash(linux: Linux) {
    let quick = 0;
    for (;;) {
      const started = performance.now();
      await linux.run('/bin/bash', BASH_ARGS, { env: ENV, cwd: HOME, uid: USER_ID, gid: USER_ID });
      quick = performance.now() - started < QUICK_EXIT_MS ? quick + 1 : 0;
      if (quick >= QUICK_EXITS) throw new Error('bash keeps exiting as soon as it starts');
      this.host.write(`\r\n${dim('bash exited, so a new one was started.')}\r\n`);
    }
  }
}
