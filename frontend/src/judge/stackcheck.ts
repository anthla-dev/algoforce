// Adds a stack-overflow check to a program linked by wasm-ld.
//
// The C stack lives at the bottom of WebAssembly memory (wasm-ld puts it first) and grows down
// toward address 0. A program that needs more than the reserved stack (deep recursion with large
// local arrays, a huge local array in main) drives the stack pointer below 0, where it wraps to
// an address near 4 GiB. In Chromium the next store there crashed the whole tab instead of
// trapping. So after every write to the stack pointer this inserts
//
//     if ((int)sp < 0) { __cfide_stack_overflow = 1; unreachable; }
//
// which turns the overflow into an ordinary trap the runner can recognise through the exported
// flag. Valid stack pointers are below 2 GiB, so the signed test needs no knowledge of the layout.
//
// Anything unexpected (an unknown opcode, a different global layout, a module that fails
// validation afterwards) returns null, and the caller keeps the original binary.

export const OVERFLOW_FLAG = '__cfide_stack_overflow';

class Reader {
  constructor(readonly b: Uint8Array, public p = 0) {}
  byte(): number {
    if (this.p >= this.b.length) throw new Error('unexpected end of module');
    return this.b[this.p++];
  }
  u32(): number {
    let result = 0, shift = 0, x: number;
    do { x = this.byte(); result += (x & 0x7f) * 2 ** shift; shift += 7; } while (x & 0x80);
    return result;
  }
  skipLeb(): void { while (this.byte() & 0x80); }
  skip(n: number): void { this.p += n; if (this.p > this.b.length) throw new Error('unexpected end of module'); }
}

function leb(n: number): number[] {
  const out: number[] = [];
  do {
    let x = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) x |= 0x80;
    out.push(x);
  } while (n > 0);
  return out;
}

function skipBlockType(r: Reader): void {
  const t = r.b[r.p];
  if (t === 0x40 || (t >= 0x6f && t <= 0x7f)) r.p++;
  else r.skipLeb(); // type index (s33)
}

function skipMemarg(r: Reader): void {
  const align = r.u32();
  if (align & 0x40) r.skipLeb(); // memory index (multi-memory)
  r.skipLeb();                   // offset
}

/** Skips one instruction's immediates; throws on opcodes we don't understand. */
function skipImmediates(r: Reader, op: number): void {
  if (op <= 0x01 || op === 0x05 || op === 0x0b || op === 0x0f || op === 0x1a || op === 0x1b) return;
  if (op >= 0x02 && op <= 0x04) return skipBlockType(r);
  if (op === 0x0c || op === 0x0d || op === 0x10 || op === 0x12 || op === 0xd2) return r.skipLeb();
  if (op === 0x0e) { const n = r.u32(); for (let i = 0; i <= n; i++) r.skipLeb(); return; }
  if (op === 0x11 || op === 0x13) { r.skipLeb(); r.skipLeb(); return; }
  if (op === 0x1c) { const n = r.u32(); r.skip(n); return; }
  if (op >= 0x20 && op <= 0x26) return r.skipLeb();
  if (op >= 0x28 && op <= 0x3e) return skipMemarg(r);
  if (op === 0x3f || op === 0x40) return r.skipLeb();
  if (op === 0x41 || op === 0x42) return r.skipLeb();
  if (op === 0x43) return r.skip(4);
  if (op === 0x44) return r.skip(8);
  if (op >= 0x45 && op <= 0xc4) return;
  if (op === 0xd0) return r.skipLeb();
  if (op === 0xd1) return;
  if (op === 0xfc) {
    const sub = r.u32();
    if (sub <= 7) return;
    if (sub === 8 || sub === 10 || sub === 12 || sub === 14) { r.skipLeb(); r.skipLeb(); return; }
    if (sub === 9 || sub === 11 || sub === 13 || (sub >= 15 && sub <= 17)) return r.skipLeb();
  }
  throw new Error(`unsupported opcode 0x${op.toString(16)}`);
}

function instrumentBody(body: Uint8Array, sp: number, check: number[]): { bytes: number[]; inserted: number } {
  const r = new Reader(body);
  const groups = r.u32();
  for (let i = 0; i < groups; i++) { r.skipLeb(); r.skipLeb(); }
  const out = Array.from(body.subarray(0, r.p));
  let inserted = 0;
  while (r.p < body.length) {
    const start = r.p;
    const op = r.byte();
    let isSpWrite = false;
    if (op === 0x24) { const idx = r.u32(); isSpWrite = idx === sp; } else skipImmediates(r, op);
    for (let i = start; i < r.p; i++) out.push(body[i]);
    if (isSpWrite) { out.push(...check); inserted++; }
  }
  return { bytes: out, inserted };
}

interface Section { id: number; start: number; end: number; payloadStart: number }

function instrument(wasm: Uint8Array): Uint8Array {
  if (wasm.length < 8 || wasm[0] !== 0 || wasm[1] !== 0x61 || wasm[2] !== 0x73 || wasm[3] !== 0x6d) throw new Error('not a wasm module');
  const r = new Reader(wasm, 8);
  const sections: Section[] = [];
  while (r.p < wasm.length) {
    const start = r.p, id = r.byte(), size = r.u32(), payloadStart = r.p;
    r.skip(size);
    sections.push({ id, start, end: r.p, payloadStart });
  }
  const find = (id: number) => sections.find((s) => s.id === id);
  const globalSec = find(6), exportSec = find(7), codeSec = find(10), importSec = find(2);
  if (!globalSec || !exportSec || !codeSec) throw new Error('missing global, export or code section');

  // Count imported globals: the first defined global comes right after them.
  let importedGlobals = 0;
  if (importSec) {
    const ir = new Reader(wasm, importSec.payloadStart);
    const n = ir.u32();
    for (let i = 0; i < n; i++) {
      ir.skip(ir.u32()); ir.skip(ir.u32()); // module, name
      const kind = ir.byte();
      if (kind === 0) ir.skipLeb();
      else if (kind === 1) { ir.byte(); const f = ir.u32(); ir.skipLeb(); if (f & 1) ir.skipLeb(); }
      else if (kind === 2) { const f = ir.u32(); ir.skipLeb(); if (f & 1) ir.skipLeb(); }
      else if (kind === 3) { ir.byte(); ir.byte(); importedGlobals++; }
      else throw new Error(`unknown import kind ${kind}`);
    }
  }

  const gr = new Reader(wasm, globalSec.payloadStart);
  const globalCount = gr.u32();
  // wasm-ld emits __stack_pointer as the first defined global: a mutable i32.
  if (globalCount < 1 || wasm[gr.p] !== 0x7f || wasm[gr.p + 1] !== 0x01) throw new Error('first global is not a mutable i32');
  const sp = importedGlobals, flag = importedGlobals + globalCount;
  const check = [
    0x23, ...leb(sp), 0x41, 0x00, 0x48,  // global.get sp; i32.const 0; i32.lt_s
    0x04, 0x40,                          // if
    0x41, 0x01, 0x24, ...leb(flag),      //   flag = 1
    0x00,                                //   unreachable
    0x0b,                                // end
  ];

  const globalPayload = [...leb(globalCount + 1), ...wasm.subarray(gr.p, globalSec.end), 0x7f, 0x01, 0x41, 0x00, 0x0b];

  const er = new Reader(wasm, exportSec.payloadStart);
  const exportCount = er.u32();
  const name = Array.from(new TextEncoder().encode(OVERFLOW_FLAG));
  const exportPayload = [...leb(exportCount + 1), ...wasm.subarray(er.p, exportSec.end), ...leb(name.length), ...name, 0x03, ...leb(flag)];

  const cr = new Reader(wasm, codeSec.payloadStart);
  const bodies = cr.u32();
  const codePayload: number[] = [...leb(bodies)];
  let inserted = 0;
  for (let i = 0; i < bodies; i++) {
    const size = cr.u32();
    const body = wasm.subarray(cr.p, cr.p + size);
    cr.skip(size);
    const res = instrumentBody(body, sp, check);
    inserted += res.inserted;
    codePayload.push(...leb(res.bytes.length));
    for (const x of res.bytes) codePayload.push(x);
  }
  if (inserted === 0) throw new Error('no stack-pointer writes found');

  const parts: Uint8Array[] = [wasm.subarray(0, 8)];
  const replacement: Record<number, number[]> = { 6: globalPayload, 7: exportPayload, 10: codePayload };
  for (const s of sections) {
    const payload = replacement[s.id];
    if (payload) parts.push(new Uint8Array([s.id, ...leb(payload.length)]), new Uint8Array(payload));
    else parts.push(wasm.subarray(s.start, s.end));
  }
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  if (!WebAssembly.validate(out)) throw new Error('instrumented module does not validate');
  return out;
}

/** Returns the instrumented module, or null if it can't be instrumented safely. */
export function addStackCheck(wasm: Uint8Array): Uint8Array | null {
  try {
    return instrument(wasm);
  } catch {
    return null;
  }
}
