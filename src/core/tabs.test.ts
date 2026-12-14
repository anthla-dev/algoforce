import { describe, expect, it } from 'vitest';
import { nameProblem, nextInputName } from './files';
import { closeTab, normalizeTabs, openTab, renameTab, visibleTabs } from './tabs';

describe('editor tabs', () => {
  it('opens a file once and shows it', () => {
    let t = openTab({ open: [], active: 'main.cpp' }, 'in1');
    t = openTab(t, 'in2');
    t = openTab(t, 'in1');
    expect(t).toEqual({ open: ['in1', 'in2'], active: 'in1' });
    expect(openTab(t, 'main.cpp')).toEqual({ open: ['in1', 'in2'], active: 'main.cpp' });
  });

  it('shows the tab to the left when the showing one closes', () => {
    const t = { open: ['in1', 'in2', 'in3'], active: 'in2' };
    expect(closeTab(t, 'in2')).toEqual({ open: ['in1', 'in3'], active: 'in1' });
    expect(closeTab({ open: ['in1'], active: 'in1' }, 'in1')).toEqual({ open: [], active: 'main.cpp' });
    expect(closeTab(t, 'in3')).toEqual({ open: ['in1', 'in2'], active: 'in2' });
  });

  it('drops tabs whose file is gone', () => {
    expect(visibleTabs({ open: ['in1', 'out1'], active: 'out1' }, { in1: '2\naa\n' })).toEqual({ open: ['in1'], active: 'main.cpp' });
  });

  it('repairs saved tabs: keeps real file names once and shows main.cpp when the active one is gone', () => {
    expect(normalizeTabs({ open: ['in1', 'in1', 'main.cpp', 'a/b', 7, 'in2'], active: 'gone' })).toEqual({ open: ['in1', 'in2'], active: 'main.cpp' });
    expect(normalizeTabs({ open: ['in1'], active: 'in1' })).toEqual({ open: ['in1'], active: 'in1' });
    expect(normalizeTabs(undefined)).toEqual({ open: [], active: 'main.cpp' });
    expect(normalizeTabs([1, 2])).toEqual({ open: [], active: 'main.cpp' });
  });

  it('renames a tab in place', () => {
    expect(renameTab({ open: ['in1', 'in2'], active: 'in1' }, 'in1', 'big')).toEqual({ open: ['big', 'in2'], active: 'big' });
  });

  it('picks the next free inN name', () => {
    expect(nextInputName({})).toBe('in1');
    expect(nextInputName({ in1: '', in2: '', in4: '' })).toBe('in3');
  });

  it('explains names that cannot be used', () => {
    expect(nameProblem('in1', { in1: '' })).toBe('in1 already exists');
    expect(nameProblem('main.cpp', {})).toBe('main.cpp is the solution');
    expect(nameProblem('a b', {})).toBe('Use letters, digits, dots, dashes and underscores');
    expect(nameProblem('in1', { in1: '' }, 'in1')).toBeNull();
    expect(nameProblem('brute.cpp', { in1: '' })).toBeNull();
  });
});
