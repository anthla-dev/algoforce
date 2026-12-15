import { describe, expect, it } from 'vitest';
import { MB, judgedTimeMs, killAfterMs, maxMemoryBytes, programMemoryKb, stackMb } from './limits';

describe('limits', () => {
  it('gives the stack a quarter of the memory limit, from 1 MB up to 64 MB', () => {
    expect([16, 64, 100, 256, 1024, 5000].map(stackMb)).toEqual([4, 16, 25, 64, 64, 64]);
    expect([0, 3, 4].map(stackMb)).toEqual([1, 1, 1]);
  });

  it('reserves the stack on top of the memory limit, within 4 GB', () => {
    expect(maxMemoryBytes(256)).toBe(320 * MB);
    expect(maxMemoryBytes(64)).toBe(80 * MB);
    expect(maxMemoryBytes(4090)).toBe(4096 * MB);
  });

  it('leaves the stack out of the memory a program is said to use', () => {
    expect(programMemoryKb(80 * MB, 64)).toBe(64 * 1024);
    expect(programMemoryKb(20 * MB + 1536, 64)).toBe(4 * 1024 + 1);
    expect(programMemoryKb(MB, 64)).toBe(0);
  });

  it('doubles the time limit for WebAssembly and stops the program half a second after that', () => {
    expect(judgedTimeMs(1000)).toBe(2000);
    expect(judgedTimeMs(1234.4)).toBe(2469);
    expect(killAfterMs(1000)).toBe(2500);
  });
});
