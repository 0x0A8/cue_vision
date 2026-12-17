import { describe, expect, it } from 'vitest';
import { POCKET_IDS } from '../table/pockets.ts';
import { cutBucket, pocketName, reasoningText, type ReasonInput } from './reasoning.ts';

const base: ReasonInput = {
  cutDeg: 31.4,
  pocketId: 'footLeft',
  objectDistance: 870,
  frozenRail: null,
  speed: 'medium',
  option: 'stun',
  tip: 'center',
  leave: { kind: 'shot', ballId: 5, cutDeg: 3, p: 0.82 },
  scratchRisk: 0,
};

describe('reasoning text', () => {
  it('names every pocket in plain English', () => {
    const names = POCKET_IDS.map(pocketName);
    expect(new Set(names).size).toBe(6);
    expect(pocketName('headRight')).toBe('head right corner');
    expect(pocketName('sideLeft')).toBe('left side');
  });

  it('buckets cut angles', () => {
    expect(cutBucket(0)).toBe('straight-in');
    expect(cutBucket(4.9)).toBe('straight-in');
    expect(cutBucket(5)).toBe('slight cut');
    expect(cutBucket(15)).toBe('half-ball cut');
    expect(cutBucket(45)).toBe('half-ball cut');
    expect(cutBucket(46)).toBe('thin cut');
  });

  it('templates the main sentence and the leave', () => {
    expect(reasoningText(base)).toBe(
      'Half-ball cut, 31° into the foot left corner, 0.9 m. Medium stun, centre ball. Leaves straight-in on the 5 (82%).',
    );
    expect(
      reasoningText({ ...base, leave: { kind: 'shot', ballId: 3, cutDeg: 50, p: 0.4 } }),
    ).toContain('Leaves a thin cut on the 3 (40%).');
  });

  it('covers frozen balls, every leave kind and scratch risk', () => {
    expect(reasoningText({ ...base, frozenRail: 'left', tip: 'bottom', option: 'draw' })).toContain(
      'Object ball frozen to the left rail. Medium draw, below centre.',
    );
    expect(reasoningText({ ...base, tip: 'top' })).toContain('above centre');
    expect(reasoningText({ ...base, leave: { kind: 'wins' } })).toContain('Wins the game.');
    expect(reasoningText({ ...base, leave: { kind: 'none' } })).toBe(
      'Half-ball cut, 31° into the foot left corner, 0.9 m. Medium stun, centre ball.',
    );
    expect(reasoningText({ ...base, leave: { kind: 'scratch' }, scratchRisk: 1 })).toMatch(
      /scratch\.$/,
    );
    expect(reasoningText({ ...base, leave: { kind: 'kiss', ballId: 12 } })).toContain(
      'run into the 12',
    );
    expect(reasoningText({ ...base, leave: { kind: 'nothing' } })).toContain('no clear next shot');
    expect(reasoningText({ ...base, scratchRisk: 1 / 3 })).toContain('Scratch risk 33%.');
  });
});
