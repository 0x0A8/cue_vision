import { describe, expect, it } from 'vitest';
import { createTableSpec } from '../table/spec.ts';
import { GRAVITY_MM_S2 } from './constants.ts';
import {
  contactState,
  objectBallReach,
  objectBallTravel,
  planStrike,
  straightTravel,
  strikeSpeedFor,
  strikeSpin,
} from './motion1d.ts';

const table = createTableSpec('9ft');
const a = table.cloth.muSlide * GRAVITY_MM_S2;
const r = table.cloth.muRoll * GRAVITY_MM_S2;

describe('straight-line motion', () => {
  it('rolls from the start at b = 0.4 and decelerates at μr·g', () => {
    expect(strikeSpin(1000, 0.4)).toBeCloseTo(1000);
    const c = contactState(1000, 0.4, 500, table);
    expect(c?.speed).toBeCloseTo(Math.sqrt(1000 ** 2 - 2 * r * 500));
    expect(c?.spin).toBeCloseTo(c?.speed ?? NaN);
  });

  it('slides with constant slip until v = w, then rolls at (5v + 2w)/7', () => {
    // Centre-ball strike: w0 = 0, slide distance 12 v²/(49 a).
    const v = 2000;
    const ds = (12 * v * v) / (49 * a);
    const mid = contactState(v, 0, ds / 2, table);
    expect(mid?.speed).toBeGreaterThan(mid?.spin ?? Infinity);
    const atRoll = contactState(v, 0, ds, table);
    expect(atRoll?.speed).toBeCloseTo((5 * v) / 7, 6);
    expect(atRoll?.spin).toBeCloseTo((5 * v) / 7, 6);
    const later = contactState(v, 0, ds + 100, table);
    expect(later?.speed).toBeCloseTo(Math.sqrt(((5 * v) / 7) ** 2 - 2 * r * 100));
  });

  it('handles overspin (b > 0.4): the ball speeds up while sliding', () => {
    const c = contactState(1000, 0.6, 10, table);
    expect(c?.speed).toBeGreaterThan(1000);
    expect(c?.spin).toBeLessThan(1500);
  });

  it('returns null when the ball stops first and reports total travel', () => {
    const total = straightTravel(1000, 0, table);
    expect(contactState(1000, 0, total + 1, table)).toBeNull();
    expect(contactState(1000, 0, total - 1, table)).not.toBeNull();
    expect(objectBallTravel(1000, table)).toBeCloseTo(total);
    expect(objectBallReach(1000, total - 1, table)).toBe(true);
    expect(objectBallReach(1000, total + 1, table)).toBe(false);
  });
});

describe('strike solver', () => {
  it('inverts contactState for b ≤ 0.4 in both the sliding and rolling regimes', () => {
    for (const b of [-0.6, -0.3, 0, 0.2, 0.4]) {
      for (const d of [50, 300, 1000, 2400]) {
        for (const vc of [1200, 2200, 3600]) {
          const V = strikeSpeedFor(b, vc, d, table);
          expect(contactState(V, b, d, table)?.speed).toBeCloseTo(vc, 6);
        }
      }
    }
    expect(() => strikeSpeedFor(0.5, 1000, 100, table)).toThrow(RangeError);
  });

  it('plans stun (w_c = 0), follow (w_c = v_c) and draw (b = −0.6)', () => {
    const stun = planStrike('stun', 2200, 600, table);
    expect(stun.contactSpin).toBeCloseTo(0, 6);
    expect(stun.contactSpeed).toBeCloseTo(2200, 6);
    expect(stun.tipOffset).toBeLessThan(0);
    const follow = planStrike('follow', 1200, 600, table);
    expect(follow.tipOffset).toBe(0.4);
    expect(follow.contactSpin).toBeCloseTo(follow.contactSpeed);
    const draw = planStrike('draw', 1200, 300, table);
    expect(draw.tipOffset).toBe(-0.6);
    expect(draw.contactSpin).toBeLessThan(-1000);
  });

  it('runs out of draw on long soft shots (spin decays with distance)', () => {
    const spins = [200, 600, 1200, 2000].map((d) => planStrike('draw', 1200, d, table).contactSpin);
    for (let i = 1; i < spins.length; i++)
      expect(spins[i]).toBeGreaterThan(spins[i - 1] ?? Infinity);
    // Very long soft draw has worn off into roll.
    const long = planStrike('draw', 600, 2400, table);
    expect(long.contactSpin).toBeCloseTo(long.contactSpeed);
  });

  it('clamps the stun tip at −0.6 on long soft shots, arriving with some roll', () => {
    const s = planStrike('stun', 1200, 2400, table);
    expect(s.tipOffset).toBe(-0.6);
    expect(s.contactSpin).toBeGreaterThan(0);
  });
});
