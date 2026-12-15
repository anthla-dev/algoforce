interface Frame {
  name: string;
  offset: string | null;
}

const V8 = /^\s*at (?:[\w.-]+\.wasm\.)?(.+?) \(wasm:\/\/.*?:wasm-function\[\d+\]:(0x[0-9a-f]+)\)\s*$/;
const V8_UNNAMED = /^\s*at wasm:\/\/.*?:wasm-function\[(\d+)\]:(0x[0-9a-f]+)\s*$/;
const FIREFOX = /^(?:[\w.-]+\.wasm\.)?(.+?)@wasm:\/\/.*?:wasm-function\[\d+\]:(0x[0-9a-f]+)\s*$/;
const SAFARI = /^<\?>\.wasm-function\[(.+)\]@\[wasm code\]\s*$/;

const RUNTIME = /^(__asan_|__wrap_|__sanitizer_)/;
const MAIN = /^(__original_main|__main_argc_argv|__main_void|main)$/;
const START = /^(_start|__wasm_call_ctors)$/;

function parse(line: string): Frame | null {
  let m = V8.exec(line);
  if (m) return { name: m[1], offset: m[2] };
  m = V8_UNNAMED.exec(line);
  if (m) return { name: `wasm-function[${m[1]}]`, offset: m[2] };
  m = FIREFOX.exec(line);
  if (m) return { name: m[1], offset: m[2] };
  m = SAFARI.exec(line);
  if (m) return { name: m[1], offset: null };
  return null;
}

const tidy = (name: string) => (MAIN.test(name) ? 'main' : name.replaceAll('std::__2::', 'std::'));

export function backtrace(stack: string, limit = 64): string {
  const frames = stack.split('\n').map(parse).filter((f): f is Frame => f !== null);
  let lastRuntime = -1;
  frames.forEach((f, i) => {
    if (RUNTIME.test(f.name)) lastRuntime = i;
  });
  const lines: string[] = [];
  for (const f of frames.slice(lastRuntime + 1)) {
    if (START.test(f.name) || lines.length >= limit) break;
    lines.push(`    #${lines.length} ${f.offset ?? '0x0'} in ${tidy(f.name)}`);
    if (MAIN.test(f.name)) break;
  }
  return lines.length ? `${lines.join('\n')}\n` : '';
}
