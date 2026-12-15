import { describe, expect, it } from 'vitest';
import {
  ALL_VIEWS, AREAS, areaOf, defaultLayout, isVisible, moveView, normalizeEnabledViews, normalizeLayout, reveal, sameLayout, setArea, withViews,
} from './layout';

const WIDTH = 1280;

describe('layout', () => {
  it('puts test cases on the right, output with the terminal at the bottom, and a folded Explorer on the left', () => {
    const l = defaultLayout(WIDTH);
    expect(l.right.views).toEqual(['cases']);
    expect(l.bottom.views).toEqual(['output', 'terminal']);
    expect(l.left).toMatchObject({ views: ['files'], open: false });
    expect(l.right).toMatchObject({ active: 'cases', open: true });
    expect(l.bottom).toMatchObject({ active: 'terminal', open: true });
  });

  it('gives Test cases 42% of the window, between 320 and 720 pixels', () => {
    expect([600, 1280, 1500, 2000].map((w) => defaultLayout(w).right.size)).toEqual([320, 538, 630, 720]);
  });

  it('keeps saved sizes only within the limits', () => {
    const sized = (left: unknown, bottom: unknown) => normalizeLayout({
      ...defaultLayout(WIDTH), left: { ...defaultLayout(WIDTH).left, size: left }, bottom: { ...defaultLayout(WIDTH).bottom, size: bottom },
    }, WIDTH, ALL_VIEWS);
    expect([sized(220, 120).left.size, sized(220, 120).bottom.size]).toEqual([220, 120]);
    expect([sized(219, 119).left.size, sized(219, 119).bottom.size]).toEqual([300, 240]);
    expect([sized(4000, 4000).left.size, sized(4001, 'tall').left.size, sized(4001, 'tall').bottom.size]).toEqual([4000, 300, 240]);
    expect(sized(250.6, 300).left.size).toBe(251);
  });

  it('does not let an area show a tab that belongs to another area', () => {
    const l = normalizeLayout({ ...defaultLayout(WIDTH), right: { views: ['cases'], active: 'terminal', open: true, size: 500 } }, WIDTH, ALL_VIEWS);
    expect(l.right.active).toBe('cases');
    expect(l.bottom.active).toBe('terminal');
  });

  it('drops a view into another area at the place it was dropped', () => {
    const l = moveView(defaultLayout(WIDTH), 'cases', 'bottom', 1);
    expect(l.bottom).toMatchObject({ views: ['output', 'cases', 'terminal'], active: 'cases' });
    expect(moveView(defaultLayout(WIDTH), 'cases', 'bottom', 0).bottom.views).toEqual(['cases', 'output', 'terminal']);
  });

  it('tells whether two layouts look the same', () => {
    const l = defaultLayout(WIDTH);
    expect(sameLayout(l, JSON.parse(JSON.stringify(l)))).toBe(true);
    for (const patch of [{ open: false }, { active: 'output' as const }, { size: 241 }, { views: ['terminal', 'output'] as ('terminal' | 'output')[] }]) {
      expect(sameLayout(l, setArea(l, 'bottom', patch))).toBe(false);
    }
    expect(sameLayout(l, setArea(l, 'left', { open: true }))).toBe(false);
    expect(sameLayout(l, setArea(l, 'right', { size: 539 }))).toBe(false);
  });

  it('adds the Explorer to layouts saved before it existed without opening an empty side bar', () => {
    const l = normalizeLayout({
      left: { views: [], active: null, open: true, size: 300 },
      right: { views: ['cases'], active: 'cases', open: true, size: 500 },
      bottom: { views: ['output', 'terminal'], active: 'terminal', open: true, size: 240 },
    }, WIDTH, ALL_VIEWS);
    expect(l.left).toMatchObject({ views: ['files'], active: 'files', open: false });
    expect(l.right.open).toBe(true);
  });

  it('moves a view to another area, opens it there and selects the next tab where it left', () => {
    const l = moveView({ ...defaultLayout(WIDTH), bottom: { ...defaultLayout(WIDTH).bottom, active: 'output' } }, 'output', 'left');
    expect(l.left).toMatchObject({ views: ['files', 'output'], active: 'output', open: true });
    expect(l.bottom).toMatchObject({ views: ['terminal'], active: 'terminal' });
  });

  it('empties an area when its last view leaves', () => {
    const l = moveView(defaultLayout(WIDTH), 'cases', 'bottom', 0);
    expect(l.right).toMatchObject({ views: [], active: null });
    expect(l.bottom.views).toEqual(['cases', 'output', 'terminal']);
    expect(l.bottom.active).toBe('cases');
  });

  it('reorders tabs within an area, before the tab dropped on', () => {
    let l = moveView(defaultLayout(WIDTH), 'cases', 'bottom');
    expect(l.bottom.views).toEqual(['output', 'terminal', 'cases']);
    l = moveView(l, 'output', 'bottom', 2);
    expect(l.bottom.views).toEqual(['terminal', 'output', 'cases']);
    l = moveView(l, 'cases', 'bottom', 0);
    expect(l.bottom.views).toEqual(['cases', 'terminal', 'output']);
    l = moveView(l, 'cases', 'bottom');
    expect(l.bottom.views).toEqual(['terminal', 'output', 'cases']);
  });

  it('opens a collapsed area when a view is dropped into it', () => {
    const base = defaultLayout(WIDTH);
    const l = moveView({ ...base, bottom: { ...base.bottom, open: false } }, 'cases', 'bottom');
    expect(l.bottom.open).toBe(true);
    expect(isVisible(l, 'cases')).toBe(true);
  });

  it('reveals a view by opening its area and selecting its tab', () => {
    const base = defaultLayout(WIDTH);
    const l = reveal({ ...base, bottom: { ...base.bottom, open: false, active: 'terminal' } }, 'output');
    expect(l.bottom).toMatchObject({ open: true, active: 'output' });
    expect(reveal(l, 'output')).toBe(l);
  });

  it('repairs saved layouts: drops unknown and repeated views and puts missing ones back home', () => {
    const l = normalizeLayout({
      left: { views: ['terminal', 'bogus', 'terminal'], active: 'nope', open: false, size: 5 },
      right: { views: ['terminal'], size: 400 },
      bottom: 'broken',
    }, WIDTH, ALL_VIEWS);
    expect(l.left).toMatchObject({ views: ['terminal', 'files'], active: 'terminal', open: false });
    expect(l.left.size).toBe(defaultLayout(WIDTH).left.size);
    expect(l.right).toMatchObject({ views: ['cases'], active: 'cases', size: 400 });
    expect(l.bottom).toMatchObject({ views: ['output'], active: 'output', open: true });
    expect(areaOf(l, 'terminal')).toBe('left');
  });

  it('uses the default layout when nothing usable was saved', () => {
    for (const saved of [undefined, null, 'text', 3]) expect(normalizeLayout(saved, WIDTH, ALL_VIEWS)).toEqual(defaultLayout(WIDTH));
  });

  it('accepts its own output unchanged', () => {
    const l = moveView(moveView(defaultLayout(WIDTH), 'terminal', 'left'), 'cases', 'bottom', 1);
    expect(normalizeLayout(JSON.parse(JSON.stringify(l)), WIDTH, ALL_VIEWS)).toEqual(l);
  });

  it('leaves turned-off views out and keeps the rest where they were', () => {
    const l = withViews(moveView(defaultLayout(WIDTH), 'terminal', 'left'), { cases: false, output: true, terminal: false });
    expect(l.left).toMatchObject({ views: ['files'], active: 'files' });
    expect(l.right).toMatchObject({ views: [], active: null });
    expect(l.bottom).toMatchObject({ views: ['output'], active: 'output' });
  });

  it('puts a view that is turned back on in its home area', () => {
    const off = withViews(defaultLayout(WIDTH), { cases: true, output: true, terminal: false });
    expect(off.bottom).toMatchObject({ views: ['output'], active: 'output' });
    const on = reveal(withViews(moveView(off, 'output', 'right'), ALL_VIEWS), 'terminal');
    expect(on.bottom).toMatchObject({ views: ['terminal'], active: 'terminal', open: true });
    expect(on.right.views).toEqual(['cases', 'output']);
  });

  it('remembers turned-off views across a reload, and keeps the Explorer', () => {
    const enabled = { cases: false, output: false, terminal: true };
    const saved = JSON.parse(JSON.stringify(withViews(defaultLayout(WIDTH), enabled)));
    const l = normalizeLayout(saved, WIDTH, enabled);
    expect(AREAS.flatMap((id) => l[id].views).sort()).toEqual(['files', 'terminal']);
    expect(l.bottom.active).toBe('terminal');
    expect(normalizeLayout(undefined, WIDTH, { cases: false, output: false, terminal: false }).bottom.views).toEqual([]);
  });

  it('keeps every view on unless the saved switches turn it off', () => {
    for (const saved of [undefined, null, 'text', [], { cases: 'no' }, { cases: 0 }]) expect(normalizeEnabledViews(saved)).toEqual(ALL_VIEWS);
    expect(normalizeEnabledViews({ cases: false, terminal: false, files: false })).toEqual({ cases: false, output: true, terminal: false });
  });
});
