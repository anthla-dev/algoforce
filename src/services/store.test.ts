import { describe, expect, it } from 'vitest';
import { createStore, persist } from './store';

describe('store', () => {
  it('tells listeners about real changes only, and stops when they unsubscribe', () => {
    const s = createStore({ n: 1 });
    const seen: number[] = [];
    const stop = s.subscribe(() => seen.push(s.get().n));
    s.update((v) => ({ n: v.n + 1 }));
    s.set(s.get());
    s.update((v) => v);
    s.set({ n: 3 });
    stop();
    s.set({ n: 4 });
    expect(seen).toEqual([2, 3]);
    expect(s.get()).toEqual({ n: 4 });
  });

  it('tells every listener there was when a change began, even one removed during it', () => {
    const s = createStore(0);
    const seen: string[] = [];
    let stopB = () => {};
    s.subscribe(() => {
      seen.push('a');
      stopB();
    });
    stopB = s.subscribe(() => seen.push('b'));
    s.set(1);
    s.set(2);
    expect(seen).toEqual(['a', 'b', 'a']);
  });

  it('saves every change it persists, and nothing before the first one', () => {
    const saved: number[] = [];
    const s = persist(createStore(1), (v) => saved.push(v));
    s.set(1);
    s.set(2);
    s.update((v) => v * 10);
    expect(saved).toEqual([2, 20]);
  });
});
