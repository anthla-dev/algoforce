import { ConsoleStdout, Fd, File, OpenFile, WASI, wasi } from '@bjorn3/browser_wasi_shim';
import { OVERFLOW_FLAG } from '../core/stackcheck';
import { FileStdout, OutputLimit, join, runProgram, trapKind } from './wasi';
import { CTRL_EOF, CTRL_GEN, CTRL_LEN, STDIN_DATA_OFFSET } from '../core/tty';

export interface TermJob {
  wasm: Uint8Array;
  stdin: Uint8Array | null;
  tty: SharedArrayBuffer | null;
  outputLimit: number;
  stackKb: number;
}

const FLUSH_BYTES = 64 * 1024;
const FLUSH_MS = 40;

const post = (m: unknown, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);

let pending: { fd: number; chunks: Uint8Array[]; bytes: number } | null = null;
let lastFlush = performance.now();

function flush() {
  if (pending && pending.bytes) {
    const data = join(pending.chunks, pending.bytes);
    post({ type: 'out', fd: pending.fd, data }, [data.buffer]);
  }
  pending = null;
  lastFlush = performance.now();
}

function emit(fd: number, b: Uint8Array) {
  if (pending && pending.fd !== fd) flush();
  pending ??= { fd, chunks: [], bytes: 0 };
  pending.chunks.push(b.slice());
  pending.bytes += b.length;
  if (pending.bytes >= FLUSH_BYTES || performance.now() - lastFlush >= FLUSH_MS) flush();
}

class TtyStdin extends Fd {
  private ctrl: Int32Array;
  private data: Uint8Array;
  private local = new Uint8Array(0);

  constructor(sab: SharedArrayBuffer) {
    super();
    this.ctrl = new Int32Array(sab, 0, 4);
    this.data = new Uint8Array(sab, STDIN_DATA_OFFSET);
  }

  fd_fdstat_get() {
    const fdstat = new wasi.Fdstat(wasi.FILETYPE_CHARACTER_DEVICE, 0);
    fdstat.fs_rights_base = BigInt(wasi.RIGHTS_FD_READ);
    return { ret: 0, fdstat };
  }

  fd_read(size: number) {
    if (!this.local.length) {
      flush();
      post({ type: 'waiting' });
      for (;;) {
        const gen = Atomics.load(this.ctrl, CTRL_GEN);
        const n = Atomics.load(this.ctrl, CTRL_LEN);
        if (n > 0) {
          this.local = this.data.slice(0, n);
          Atomics.store(this.ctrl, CTRL_LEN, 0);
          post({ type: 'drained' });
          break;
        }
        if (Atomics.load(this.ctrl, CTRL_EOF) === 1) {
          Atomics.store(this.ctrl, CTRL_EOF, 0);
          post({ type: 'drained' });
          return { ret: 0, data: new Uint8Array(0) };
        }
        Atomics.wait(this.ctrl, CTRL_GEN, gen);
      }
    }
    const take = this.local.subarray(0, Math.min(size, this.local.length));
    this.local = this.local.subarray(take.length);
    return { ret: 0, data: take.slice() };
  }
}

self.onmessage = async (e: MessageEvent<TermJob>) => {
  const { wasm, stdin, tty, outputLimit, stackKb } = e.data;
  let written = 0, exit = 0, trap: string | null = null, wallMs = 0;
  let memory: WebAssembly.Memory | null = null;
  let instance: WebAssembly.Instance | null = null;
  const stdout = new FileStdout((b) => {
    written += b.length;
    if (written > outputLimit) throw new OutputLimit();
    emit(1, b);
  });
  const stderr = new ConsoleStdout((b) => emit(2, b));
  const input = tty ? new TtyStdin(tty) : new OpenFile(new File(stdin ?? new Uint8Array(0)));
  const t0 = performance.now();
  try {
    const runtime = new WASI(['main'], [], [input, stdout, stderr]);
    const module = await WebAssembly.compile(wasm as BufferSource);
    instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: runtime.wasiImport as never });
    memory = instance.exports.memory as WebAssembly.Memory;
    exit = await runProgram(runtime, instance);
  } catch (err) {
    const flag = instance?.exports[OVERFLOW_FLAG] as WebAssembly.Global | undefined;
    trap = trapKind(err, flag?.value === 1);
  }
  wallMs = Math.round(performance.now() - t0);
  flush();
  const memoryKb = memory ? Math.max(0, (memory.buffer.byteLength >> 10) - stackKb) : 0;
  post({ type: 'exit', exit, trap, wallMs, memoryKb });
};
