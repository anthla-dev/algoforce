import { LIMITS, programMemoryKb } from '../core/limits';
import type { TermJob, TermMessage, Trap } from '../core/protocol';
import { CTRL_EOF, CTRL_GEN, CTRL_LEN, STDIN_CHUNK, STDIN_DATA_OFFSET } from '../core/tty';

export interface ExitInfo {
  exit: number;
  trap: Trap | null;
  wallMs: number;
  memoryKb: number;
  killed: boolean;
  error: string | null;
}

interface Process {
  write: (bytes: Uint8Array) => void;
  end: () => void;
  kill: () => void;
  done: Promise<ExitInfo>;
}

interface SpawnOptions {
  stdin: Uint8Array | 'tty';
  memoryMb: number;
  onOutput: (fd: 1 | 2, data: Uint8Array) => void;
}

export const canTypeInput = () => typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true;

export function spawn(wasm: Uint8Array, opts: SpawnOptions): Process {
  const worker = new Worker(new URL('../workers/term.worker.ts', import.meta.url), { type: 'module' });
  const tty = opts.stdin === 'tty' ? new SharedArrayBuffer(STDIN_DATA_OFFSET + STDIN_CHUNK) : null;
  const ctrl = tty ? new Int32Array(tty, 0, 4) : null;
  const data = tty ? new Uint8Array(tty, STDIN_DATA_OFFSET) : null;
  const queue: Uint8Array[] = [];
  let eofWanted = false;
  let settle: (info: ExitInfo) => void = () => {};
  let finished = false;

  const wake = () => {
    Atomics.add(ctrl!, CTRL_GEN, 1);
    Atomics.notify(ctrl!, CTRL_GEN);
  };

  const pump = () => {
    if (!ctrl || !data || Atomics.load(ctrl, CTRL_LEN) !== 0 || Atomics.load(ctrl, CTRL_EOF) !== 0) return;
    if (queue.length) {
      let n = 0;
      while (queue.length && n < STDIN_CHUNK) {
        const chunk = queue[0];
        const take = Math.min(chunk.length, STDIN_CHUNK - n);
        data.set(chunk.subarray(0, take), n);
        n += take;
        if (take === chunk.length) queue.shift();
        else queue[0] = chunk.subarray(take);
      }
      Atomics.store(ctrl, CTRL_LEN, n);
      wake();
    } else if (eofWanted) {
      eofWanted = false;
      Atomics.store(ctrl, CTRL_EOF, 1);
      wake();
    }
  };

  const finish = (info: Partial<ExitInfo>) => {
    if (finished) return;
    finished = true;
    worker.terminate();
    settle({ exit: 0, trap: null, wallMs: 0, memoryKb: 0, killed: false, error: null, ...info });
  };

  const done = new Promise<ExitInfo>((resolve) => {
    settle = resolve;
  });

  worker.onmessage = (e: MessageEvent<TermMessage>) => {
    const m = e.data;
    if (m.type === 'out') opts.onOutput(m.fd, m.data);
    else if (m.type === 'drained') pump();
    else finish({ exit: m.exit, trap: m.trap, wallMs: m.wallMs, memoryKb: programMemoryKb(m.memoryBytes, opts.memoryMb) });
  };
  worker.onerror = (e) => finish({ error: e.message || 'the program runner crashed' });

  const job: TermJob = {
    wasm: wasm.slice(),
    stdin: opts.stdin === 'tty' ? null : opts.stdin,
    tty,
    outputLimit: LIMITS.outputBytes,
  };
  worker.postMessage(job);

  return {
    write(bytes) {
      if (finished || !bytes.length) return;
      queue.push(bytes);
      pump();
    },
    end() {
      if (finished) return;
      eofWanted = true;
      pump();
    },
    kill() {
      finish({ killed: true });
    },
    done,
  };
}
