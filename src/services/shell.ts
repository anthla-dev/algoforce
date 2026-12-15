import { parse, type Command } from '../core/command';
import { SOURCE, fileRoom, fileText, hasFile, isFileName, withoutDotSlash, type Files } from '../core/files';
import { formatBytes } from '../core/format';
import { COMPILERS, planCompile } from '../core/gpp';
import { KB, LIMITS, MB } from '../core/limits';
import type { Standard } from '../core/problem';
import type { Trap } from '../core/protocol';
import { compile } from './compiler';
import { canTypeInput, spawn, type ExitInfo } from './process';
import { LOCAL_KEYS, readLocal, writeLocal } from './storage';

export interface ShellHost {
  write: (text: string) => void;
  cols: () => number;
  clearScreen: () => void;
  source: () => string;
  std: () => Standard;
  memoryMb: () => number;
  files: () => Files;
  setFile: (name: string, text: string | null) => void;
  openFile: (name: string) => void;
}

interface Program {
  wasm: Uint8Array;
  ubsan: boolean;
  memoryMb: number;
}

interface Sink {
  write: (text: string) => void;
  close: () => void;
  terminal: boolean;
}

interface Input {
  line: string;
  onLine: (text: string) => void;
  onEof: () => void;
  onInterrupt: () => void;
}

const PROMPT = '\x1b[32m$\x1b[0m ';
const PROMPT_LEN = 2;
const HINT = 'type help to see the commands';
const HISTORY_MAX = 200;
const HISTORY_LINE_MAX = 4096;
const BUILTINS = ['cat', 'cd', 'clear', 'code', 'echo', 'help', 'ls', 'rm', 'time'];

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;

const HELP = [
  `Compile the editor's code (it is ${SOURCE}) with your usual flags:`,
  `  g++ ${SOURCE} -o main -O2 -Wall -Wextra -Wconversion -D_GLIBCXX_DEBUG`,
  'Run it and type the input; Ctrl+D ends the input, Ctrl+C stops the program:',
  '  ./main',
  `Keep a test in a file: click + beside ${SOURCE} (or type code in1), paste the input there, then run on it:`,
  '  ./main < in1        ./main < in1 > out1',
  'Other .cpp files compile the same way, such as a brute force: g++ brute.cpp -o brute',
  'Also: ls, cat FILE, code FILE (opens it in the editor), echo TEXT > FILE, rm FILE, time ./main < in1, clear.',
  'Join commands with && or ;. Ctrl+V pastes, Ctrl+C copies what you select. Files are saved with the problem.',
  '',
].join('\n');

function trapMessage(trap: Trap, ubsan: boolean) {
  switch (trap.kind) {
    case 'SIGSEGV': return 'Segmentation fault (out-of-bounds memory access)';
    case 'SIGFPE': return 'Floating point exception (division by zero)';
    case 'SIGABRT': return ubsan ? 'Aborted (undefined behavior, or a failed check)' : 'Aborted';
    case 'STACK':
    case 'STACK_OVERFLOW': return 'Stack overflow (recursion too deep)';
    case 'OLE': return `Output limit exceeded (more than ${formatBytes(LIMITS.outputBytes)})`;
    case 'ERROR': return `Runtime error: ${trap.message}`;
  }
}

function splitKeys(data: string): string[] {
  const keys: string[] = [];
  let i = 0;
  while (i < data.length) {
    if (data[i] === '\x1b' && i + 1 < data.length) {
      if (data[i + 1] === '[') {
        let j = i + 2;
        while (j < data.length && !(data.charCodeAt(j) >= 0x40 && data.charCodeAt(j) <= 0x7e)) j++;
        keys.push(data.slice(i, j + 1));
        i = j + 1;
      } else if (data[i + 1] === 'O') {
        keys.push(data.slice(i, i + 3));
        i += 3;
      } else {
        keys.push(data.slice(i, i + 2));
        i += 2;
      }
      continue;
    }
    let j = i;
    while (j < data.length) {
      const c = data.charCodeAt(j);
      if (c < 0x20 || c === 0x7f) break;
      j++;
    }
    if (j > i) {
      keys.push(data.slice(i, j));
      i = j;
      continue;
    }
    keys.push(data[i]);
    i += 1;
  }
  return keys;
}

const printable = (k: string) => !k.startsWith('\x1b') && k >= ' ' && k !== '\x7f';

function loadHistory(): string[] {
  const h = readLocal(LOCAL_KEYS.history);
  return Array.isArray(h) ? h.filter((x): x is string => typeof x === 'string').slice(-HISTORY_MAX) : [];
}

export class Shell {
  private programs = new Map<string, Program>();
  private mode: 'prompt' | 'input' | 'busy' = 'busy';
  private line = '';
  private cursor = 0;
  private drawn = 0;
  private history = loadHistory();
  private histPos = this.history.length;
  private draft = '';
  private pending = '';
  private echo = '';
  private dirty = false;
  private input: Input | null = null;
  private interrupt: (() => void) | null = null;
  private atLineStart = true;
  private lastRun: ExitInfo | null = null;
  private tooLong = 0;
  private problem = 0;

  constructor(private host: ShellHost) {}

  start() {
    this.prompt();
  }

  newProblem() {
    this.problem++;
    this.programs.clear();
    this.stop();
  }

  stop() {
    this.pending = '';
    if (this.input) {
      this.input.line = '';
      this.input.onInterrupt();
    } else this.interrupt?.();
  }

  clear() {
    this.host.clearScreen();
    this.atLineStart = true;
    if (this.mode === 'prompt') {
      this.drawn = 0;
      this.render(true);
    }
  }

  receive(data: string) {
    if (this.mode === 'busy') {
      if (data.includes('\x03')) {
        this.pending = '';
        this.interrupt?.();
      } else this.pending += data;
      return;
    }
    const keys = splitKeys(data);
    for (let k = 0; k < keys.length; k++) {
      if (this.isBusy()) {
        this.pending += keys.slice(k).join('');
        break;
      }
      if (this.mode === 'prompt') this.promptKey(keys[k]);
      else this.inputKey(keys[k]);
    }
    this.flushEcho();
    if (this.tooLong && this.mode === 'prompt') {
      const size = this.tooLong < MB ? `${Math.ceil(this.tooLong / KB)} KB` : `${(this.tooLong / MB).toFixed(1)} MB`;
      this.tooLong = 0;
      this.render();
      this.out(`\n${dim(`[that paste is ${size}, too long for a command (${formatBytes(LIMITS.commandChars)} at most), so it was left out; for a big input, paste it into a file tab, then run ./main < in1]`)}\n`);
      this.render(true);
    } else if (this.dirty && this.mode === 'prompt') this.render();
  }

  private isBusy() {
    return this.mode === 'busy';
  }

  private out(text: string) {
    if (!text) return;
    this.host.write(text);
    this.atLineStart = text.endsWith('\n') || text.endsWith('\n\x1b[0m');
  }

  private flushEcho() {
    if (this.echo) {
      this.out(this.echo);
      this.echo = '';
    }
  }

  private fail(message: string, status = 1) {
    this.out(`${message}\n`);
    return status;
  }

  private prompt() {
    if (!this.atLineStart) this.out('\n');
    this.mode = 'prompt';
    this.line = '';
    this.cursor = 0;
    this.drawn = 0;
    this.histPos = this.history.length;
    this.render(true);
    if (this.pending) {
      const p = this.pending;
      this.pending = '';
      this.receive(p);
    }
  }

  private render(fresh = false) {
    this.dirty = false;
    const cols = Math.max(1, this.host.cols());
    let s = '';
    const up = fresh ? 0 : Math.floor(this.drawn / cols);
    if (up > 0) s += `\x1b[${up}A`;
    s += `\r\x1b[J${PROMPT}${this.line}`;
    if (!this.line && this.history.length === 0) {
      s += `${dim(HINT)}\r\x1b[${PROMPT_LEN}C`;
      this.drawn = PROMPT_LEN;
    } else {
      const end = PROMPT_LEN + this.line.length;
      if (end % cols === 0) s += '\n';
      const target = PROMPT_LEN + this.cursor;
      const rows = Math.floor(end / cols) - Math.floor(target / cols);
      if (rows > 0) s += `\x1b[${rows}A`;
      s += '\r';
      if (target % cols) s += `\x1b[${target % cols}C`;
      this.drawn = target;
    }
    this.host.write(s);
    this.atLineStart = false;
  }

  private setLine(line: string, cursor = line.length) {
    this.line = line;
    this.cursor = cursor;
    this.dirty = true;
  }

  private promptKey(k: string) {
    const { line, cursor } = this;
    if (printable(k)) {
      if (line.length + k.length > LIMITS.commandChars) {
        this.tooLong = k.length;
        return;
      }
      return this.setLine(line.slice(0, cursor) + k + line.slice(cursor), cursor + k.length);
    }
    switch (k) {
      case '\r':
      case '\n': {
        this.cursor = line.length;
        this.render();
        this.out('\n');
        this.mode = 'busy';
        void this.execute(line);
        return;
      }
      case '\x7f':
      case '\b':
        if (cursor > 0) this.setLine(line.slice(0, cursor - 1) + line.slice(cursor), cursor - 1);
        return;
      case '\x1b[3~':
      case '\x04':
        if (cursor < line.length) this.setLine(line.slice(0, cursor) + line.slice(cursor + 1), cursor);
        return;
      case '\x1b[D': case '\x02':
        if (cursor > 0) this.setLine(line, cursor - 1);
        return;
      case '\x1b[C': case '\x06':
        if (cursor < line.length) this.setLine(line, cursor + 1);
        return;
      case '\x1b[H': case '\x1bOH': case '\x1b[1~': case '\x01':
        return this.setLine(line, 0);
      case '\x1b[F': case '\x1bOF': case '\x1b[4~': case '\x05':
        return this.setLine(line, line.length);
      case '\x1b[1;5D': case '\x1bb': {
        const m = /\S+\s*$/.exec(line.slice(0, cursor));
        return this.setLine(line, m ? m.index : 0);
      }
      case '\x1b[1;5C': case '\x1bf': {
        const m = /^\s*\S+/.exec(line.slice(cursor));
        return this.setLine(line, cursor + (m ? m[0].length : line.length - cursor));
      }
      case '\x15':
        return this.setLine(line.slice(cursor), 0);
      case '\x0b':
        return this.setLine(line.slice(0, cursor), cursor);
      case '\x17': {
        const m = /\S*\s*$/.exec(line.slice(0, cursor))!;
        return this.setLine(line.slice(0, m.index) + line.slice(cursor), m.index);
      }
      case '\x1b[A':
        if (this.histPos > 0) {
          if (this.histPos === this.history.length) this.draft = line;
          this.histPos--;
          this.setLine(this.history[this.histPos]);
        }
        return;
      case '\x1b[B':
        if (this.histPos < this.history.length) {
          this.histPos++;
          this.setLine(this.histPos === this.history.length ? this.draft : this.history[this.histPos]);
        }
        return;
      case '\x03':
        this.cursor = line.length;
        this.render();
        this.out('^C\n');
        this.prompt();
        return;
      case '\x0c':
        this.clear();
        return;
      case '\t':
        this.complete();
        return;
    }
  }

  private names() {
    return [SOURCE, ...Object.keys(this.host.files()), ...this.programs.keys()];
  }

  private complete() {
    const before = this.line.slice(0, this.cursor);
    const word = /\S*$/.exec(before)![0];
    const head = before.slice(0, before.length - word.length);
    const first = /(^|&&|;)\s*$/.test(head);
    const dotSlash = word.startsWith('./');
    const prefix = dotSlash ? word.slice(2) : word;
    const pool = dotSlash ? [...this.programs.keys()] : first ? [...COMPILERS, ...BUILTINS, ...this.programs.keys()] : this.names();
    const matches = [...new Set(pool)].filter((c) => c.startsWith(prefix)).sort();
    if (!matches.length) return;
    let common = matches[0];
    for (const m of matches) while (!m.startsWith(common)) common = common.slice(0, -1);
    const add = common.slice(prefix.length) + (matches.length === 1 ? ' ' : '');
    if (add) {
      this.setLine(this.line.slice(0, this.cursor) + add + this.line.slice(this.cursor), this.cursor + add.length);
    } else {
      const saved = this.cursor;
      this.cursor = this.line.length;
      this.render();
      this.out(`\n${matches.join('  ')}\n`);
      this.drawn = 0;
      this.cursor = saved;
      this.render(true);
    }
  }

  private inputKey(k: string) {
    const input = this.input!;
    if (printable(k)) {
      input.line += k;
      this.echo += k;
      return;
    }
    switch (k) {
      case '\r':
      case '\n': {
        const text = `${input.line}\n`;
        input.line = '';
        this.echo += '\n';
        this.flushEcho();
        input.onLine(text);
        return;
      }
      case '\x7f':
      case '\b':
        if (input.line) {
          input.line = input.line.slice(0, -1);
          this.echo += '\b \b';
        }
        return;
      case '\x15':
        this.echo += '\b \b'.repeat(input.line.length);
        input.line = '';
        return;
      case '\x04':
        this.flushEcho();
        if (input.line) {
          const text = input.line;
          input.line = '';
          this.echo += '\n';
          this.flushEcho();
          input.onLine(`${text}\n`);
        }
        input.onEof();
        return;
      case '\x03':
        this.flushEcho();
        input.onInterrupt();
        return;
    }
  }

  private enterInput(handlers: Omit<Input, 'line'>) {
    this.input = { line: '', ...handlers };
    this.mode = 'input';
    if (this.pending) {
      const p = this.pending;
      this.pending = '';
      this.receive(p);
    }
  }

  private leaveInput() {
    if (this.input?.line) this.pending = this.input.line + this.pending;
    this.input = null;
    if (this.mode === 'input') this.mode = 'busy';
  }

  private remember(line: string) {
    if (!line.trim() || line.length > HISTORY_LINE_MAX || this.history[this.history.length - 1] === line) return;
    this.history.push(line);
    if (this.history.length > HISTORY_MAX) this.history.splice(0, this.history.length - HISTORY_MAX);
    writeLocal(LOCAL_KEYS.history, this.history);
  }

  private async execute(line: string) {
    this.remember(line);
    const steps = parse(line);
    if ('error' in steps) {
      this.fail(`skeletal: ${steps.error}`);
      this.prompt();
      return;
    }
    let status = 0;
    for (let i = 0; i < steps.length; i++) {
      if (i > 0 && steps[i - 1].then === '&&' && status !== 0) continue;
      try {
        status = await this.run(steps[i].command);
      } catch (e) {
        status = this.fail(`skeletal: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (status === 130) break;
    }
    this.interrupt = null;
    this.prompt();
  }

  private readFile(name: string): string | null {
    if (name === SOURCE || name === `./${SOURCE}`) return this.host.source();
    return fileText(this.host.files(), withoutDotSlash(name)) ?? null;
  }

  private terminalSink(): Sink {
    let shown = 0;
    let cut = false;
    return {
      terminal: true,
      write: (text) => {
        if (cut) return;
        if (shown + text.length > LIMITS.terminalChars) {
          this.out(text.slice(0, LIMITS.terminalChars - shown));
          this.out(`\n${dim(`[output cut off after ${formatBytes(LIMITS.terminalChars)} in the terminal; use > FILE to keep all of it]`)}\n`);
          cut = true;
          return;
        }
        shown += text.length;
        this.out(text);
      },
      close: () => {},
    };
  }

  private fileSink(target: { file: string; append: boolean }): Sink | string {
    const name = withoutDotSlash(target.file);
    if (name === SOURCE) return `skeletal: ${SOURCE} is the editor's code and can't be written here`;
    if (!isFileName(name)) return `skeletal: ${target.file}: can't create a file with that name`;
    const files = this.host.files();
    if (!hasFile(files, name) && Object.keys(files).length >= LIMITS.maxFiles) return `skeletal: ${name}: too many files (at most ${LIMITS.maxFiles}); rm some first`;
    let text = target.append ? fileText(files, name) ?? '' : '';
    const room = fileRoom(files, name);
    if (text.length > room) text = text.slice(0, room);
    let cut = false;
    const problem = this.problem;
    this.programs.delete(name);
    this.host.setFile(name, text);
    return {
      terminal: false,
      write: (t) => {
        if (cut || problem !== this.problem) return;
        if (text.length + t.length > room) {
          text += t.slice(0, room - text.length);
          cut = true;
        } else text += t;
      },
      close: () => {
        if (problem !== this.problem) return;
        this.host.setFile(name, text);
        if (cut) {
          const why = room < LIMITS.fileChars ? `files can hold ${formatBytes(LIMITS.totalFileChars)} in all` : `a file can hold ${formatBytes(LIMITS.fileChars)}`;
          this.out(`${dim(`[${name} was cut off at ${(room / MB).toFixed(1)} MB: ${why}]`)}\n`);
        }
      },
    };
  }

  private async run(cmd: Command): Promise<number> {
    let stdin: string | null = null;
    if (cmd.stdin !== null) {
      stdin = this.readFile(cmd.stdin);
      if (stdin === null) return this.fail(`skeletal: ${cmd.stdin}: No such file or directory`);
    }
    const sink = cmd.stdout ? this.fileSink(cmd.stdout) : this.terminalSink();
    if (typeof sink === 'string') return this.fail(sink);
    try {
      return await this.dispatch(cmd.argv[0], cmd.argv.slice(1), stdin, sink);
    } finally {
      sink.close();
    }
  }

  private async dispatch(name: string, args: string[], stdin: string | null, sink: Sink): Promise<number> {
    switch (name) {
      case 'help':
        sink.write(HELP);
        return 0;
      case 'clear':
        this.clear();
        return 0;
      case 'cd':
        return 0;
      case 'echo': {
        const noNewline = args[0] === '-n';
        sink.write(`${(noNewline ? args.slice(1) : args).join(' ')}${noNewline ? '' : '\n'}`);
        return 0;
      }
      case 'ls': {
        const programs = new Set(this.programs.keys());
        const names = [...new Set(this.names())].sort();
        sink.write(`${names.map((n) => (programs.has(n) && sink.terminal ? `\x1b[1;32m${n}\x1b[0m` : n)).join(sink.terminal ? '  ' : '\n')}\n`);
        return 0;
      }
      case 'cat': {
        if (!args.length) {
          if (stdin !== null) {
            sink.write(stdin);
            return 0;
          }
          return this.readTyped((text) => sink.write(text));
        }
        let status = 0;
        for (const a of args) {
          const text = this.readFile(a);
          if (text === null) status = this.fail(`cat: ${a}: No such file or directory`);
          else sink.write(text);
        }
        return status;
      }
      case 'rm': {
        const force = args.some((a) => /^-\w*f/.test(a));
        let status = 0;
        for (const a of args.filter((x) => !x.startsWith('-'))) {
          const n = withoutDotSlash(a);
          if (n === SOURCE) status = this.fail(`rm: ${SOURCE} is the editor's code and can't be removed`);
          else if (this.programs.delete(n)) continue;
          else if (hasFile(this.host.files(), n)) this.host.setFile(n, null);
          else if (!force) status = this.fail(`rm: cannot remove '${a}': No such file or directory`);
        }
        return status;
      }
      case 'code': {
        if (!args.length) return this.fail('code: name a file to open, like code in1');
        let status = 0;
        for (const a of args) {
          const name = withoutDotSlash(a);
          if (name === SOURCE) {
            this.host.openFile(name);
            continue;
          }
          if (!isFileName(name)) {
            status = this.fail(`code: ${a}: can't create a file with that name`);
            continue;
          }
          if (this.programs.has(name)) {
            status = this.fail(`code: ${a} is a compiled program, not a text file`);
            continue;
          }
          const files = this.host.files();
          if (!hasFile(files, name)) {
            if (Object.keys(files).length >= LIMITS.maxFiles) {
              status = this.fail(`code: ${name}: too many files (at most ${LIMITS.maxFiles}); rm some first`);
              continue;
            }
            this.host.setFile(name, '');
          }
          this.host.openFile(name);
        }
        return status;
      }
      case 'time': {
        if (!args.length) return 0;
        this.lastRun = null;
        const t0 = performance.now();
        const status = await this.dispatch(args[0], args.slice(1), stdin, sink);
        if (status === 130) return status;
        const run = this.lastRun as ExitInfo | null;
        const ms = run ? run.wallMs : Math.round(performance.now() - t0);
        const mem = run ? ` · memory ${(run.memoryKb / 1024).toFixed(1)} MB` : '';
        if (!this.atLineStart) this.out('\n');
        this.out(`${dim(`real ${ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`}${mem}`)}\n`);
        return status;
      }
    }
    if (COMPILERS.includes(name)) return this.compile(name, args);
    const program = this.findProgram(name);
    if (program) return this.exec(program, stdin, sink);
    const plain = withoutDotSlash(name);
    if (plain === SOURCE || hasFile(this.host.files(), plain)) return this.fail(`skeletal: ${name}: Permission denied`, 126);
    if (name.startsWith('./')) return this.fail(`skeletal: ${name}: No such file or directory`, 127);
    const compiled = [...this.programs.keys()];
    const hint = compiled.length
      ? ` (your compiled program${compiled.length > 1 ? 's are' : ' is'} ${compiled.map((n) => `./${n}`).join(', ')})`
      : this.history.length < 3 ? ' (type help to see the commands)' : '';
    return this.fail(`${name}: command not found${hint}`, 127);
  }

  private findProgram(name: string): Program | null {
    const plain = withoutDotSlash(name);
    return this.programs.get(plain) ?? this.programs.get(`${plain}.exe`) ?? this.programs.get(plain.replace(/\.exe$/, '')) ?? null;
  }

  private readTyped(onText: (text: string) => void): Promise<number> {
    return new Promise((resolve) => {
      this.enterInput({
        onLine: onText,
        onEof: () => {
          this.leaveInput();
          resolve(0);
        },
        onInterrupt: () => {
          this.out('^C\n');
          this.leaveInput();
          resolve(130);
        },
      });
    });
  }

  private async compile(name: string, args: string[]): Promise<number> {
    const memoryMb = this.host.memoryMb();
    const plan = planCompile(name, args, { memoryMb, std: this.host.std(), files: Object.keys(this.host.files()) });
    if ('error' in plan) return this.fail(plan.error);
    for (const note of plan.notes) this.out(`${dim(`${name}: note: ${note}`)}\n`);
    this.host.write(dim(`compiling ${plan.source}…`));
    const problem = this.problem;
    const job = compile(this.readFile(plan.source) ?? '', plan.args, plan.source);
    this.interrupt = job.cancel;
    const res = await job.result;
    this.interrupt = null;
    this.host.write('\r\x1b[K');
    this.atLineStart = true;
    if (res.reason === 'cancelled' || problem !== this.problem) return this.fail('^C', 130);
    if (res.log) this.out(res.log.endsWith('\n') ? res.log : `${res.log}\n`);
    if (!res.ok || !res.wasm) return res.reason ? this.fail(`${name}: ${res.reason}`) : 1;
    if (hasFile(this.host.files(), plan.output)) this.host.setFile(plan.output, null);
    this.programs.set(plan.output, { wasm: res.wasm, ubsan: plan.ubsan, memoryMb });
    return 0;
  }

  private async exec(program: Program, stdin: string | null, sink: Sink): Promise<number> {
    if (stdin === null && !canTypeInput()) {
      this.out(`${dim('type the input, then press Ctrl+D to run')}\n`);
      let typed = '';
      if ((await this.readTyped((t) => { typed += t; })) === 130) return 130;
      stdin = typed;
    }
    const decoders = [new TextDecoder(), new TextDecoder(), new TextDecoder()];
    const proc = spawn(program.wasm, {
      stdin: stdin === null ? 'tty' : new TextEncoder().encode(stdin),
      memoryMb: program.memoryMb,
      onOutput: (fd, data) => {
        const text = decoders[fd].decode(data, { stream: true });
        if (fd === 1) sink.write(text);
        else this.out(text);
      },
    });
    this.interrupt = () => proc.kill();
    if (stdin === null) {
      const encoder = new TextEncoder();
      this.enterInput({
        onLine: (text) => proc.write(encoder.encode(text)),
        onEof: () => proc.end(),
        onInterrupt: () => proc.kill(),
      });
    }
    const info = await proc.done;
    this.interrupt = null;
    this.leaveInput();
    sink.write(decoders[1].decode());
    this.out(decoders[2].decode());
    this.lastRun = info;
    if (!this.atLineStart && (info.killed || info.error || info.trap || info.exit)) this.out('\n');
    if (info.killed) return this.fail('^C', 130);
    if (info.error) return this.fail(`skeletal: ${info.error}`);
    if (info.trap) return this.fail(red(trapMessage(info.trap, program.ubsan)), info.trap.kind === 'OLE' ? 1 : 134);
    if (info.exit !== 0) this.out(`${dim(`exit code ${info.exit}`)}\n`);
    return info.exit;
  }
}
