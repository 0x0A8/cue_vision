import { describe, expect, it } from 'vitest';
import { ghostGeometry } from './ghost.ts';

const R = 28.575;

describe('ghostGeometry', () => {
  it('straight-in shot has zero cut and ghost 2R behind the object ball', () => {
    const g = ghostGeometry({ x: -500, y: 0 }, { x: 0, y: 0 }, { x: 800, y: 0 }, R);
    expect(g).not.toBeNull();
    expect(g?.ghost.x).toBeCloseTo(-2 * R);
    expect(g?.cutAngle).toBeCloseTo(0);
    expect(g?.cueDistance).toBeCloseTo(500 - 2 * R);
    expect(g?.objectDistance).toBeCloseTo(800);
  });

  it('computes cut angles', () => {
    // Object to aim along +x; cue approaching at 45° to the object line.
    const ghost = { x: -2 * R, y: 0 };
    const cue = { x: ghost.x - 300, y: ghost.y - 300 };
    const g = ghostGeometry(cue, { x: 0, y: 0 }, { x: 600, y: 0 }, R);
    expect(g?.cutAngle).toBeCloseTo(Math.PI / 4);
  });

  it('returns null for degenerate input', () => {
    expect(ghostGeometry({ x: -100, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, R)).toBeNull();
    expect(ghostGeometry({ x: -2 * R, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, R)).toBeNull();
  });
});
