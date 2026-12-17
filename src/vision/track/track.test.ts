import { describe, expect, it } from 'vitest';
import { createTableSpec } from '../../engine/table/spec.ts';
import { computePockets } from '../../engine/table/pockets.ts';
import { mulberry32 } from '../../engine/random.ts';
import { inferPocket, signedAimErrorDeg, wrapAngle } from './aim.ts';
import { analyzeShot, type TrackData } from './analyze.ts';
import { labelComponents, majorityFilter, momentsOf } from './components.ts';
import { CvKalman } from './kalman.ts';
import { anchoredDirection, straightSegmentLength } from './lineFit.ts';

const deg = (d: number) => (d * Math.PI) / 180;

describe('CvKalman', () => {
  it('tracks constant velocity from noisy positions', () => {
    const kf = new CvKalman(0, 0, { q: 1e4, measSigma: 2, posSigma0: 2, velSigma0: 2000 });
    let seed = 1;
    const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 4;
    for (let k = 1; k <= 60; k++) {
      kf.predict(1 / 60);
      kf.update(1500 * (k / 60) + noise(), -600 * (k / 60) + noise());
    }
    expect(kf.vx).toBeCloseTo(1500, -2);
    expect(kf.vy).toBeCloseTo(-600, -2);
    expect(Math.abs(kf.x - 1500)).toBeLessThan(3);
    expect(kf.mahalanobis2(kf.x, kf.y)).toBe(0);
    expect(kf.mahalanobis2(kf.x + 50, kf.y)).toBeGreaterThan(9);
  });
  it('reset sets state and covariance', () => {
    const kf = new CvKalman(0, 0);
    kf.reset(10, 20, 30, 40, 3, 100);
    expect([kf.x, kf.y, kf.vx, kf.vy]).toEqual([10, 20, 30, 40]);
    expect(kf.posSigma).toBeCloseTo(3);
  });
});

describe('anchored line fit', () => {
  it('recovers the direction through the anchor with noise and streaks', () => {
    const rng = mulberry32(7);
    const a = { x: 100, y: -50 };
    const th = deg(33.3);
    const pts = Array.from({ length: 20 }, (_, i) => {
      const d = 20 + i * 20;
      return {
        x: a.x + d * Math.cos(th) + (rng() - 0.5) * 3,
        y: a.y + d * Math.sin(th) + (rng() - 0.5) * 3,
        streak: { angle: th + Math.PI, length: 40 },
      };
    });
    const fit = anchoredDirection(a, pts);
    expect(fit).not.toBeNull();
    expect(Math.abs(wrapAngle((fit?.angle ?? 0) - th))).toBeLessThan(deg(0.3));
    expect(fit?.span).toBeGreaterThan(390);
  });
  it('stops the straight segment at a deviation (cushion bounce)', () => {
    const a = { x: 0, y: 0 };
    const pts = [];
    for (let i = 1; i <= 10; i++) pts.push({ x: i * 30, y: 0 });
    for (let i = 1; i <= 5; i++) pts.push({ x: 300 + i * 20, y: i * 25 });
    expect(straightSegmentLength(a, pts)).toBe(10);
    expect(straightSegmentLength(a, pts.slice(0, 10))).toBe(10);
  });
});

describe('aim error sign and pocket inference', () => {
  it('positive = overcut (rotated away from the cue-ball side), negative = undercut', () => {
    const ideal = 0; // object ball should go along +x
    // Cue ball approaching from below-left (rotated −20° from the ideal): the cut sends the
    // object ball to the cue ball's left; rotating further left (+) is an overcut.
    const cueDir = { x: Math.cos(deg(-20)), y: Math.sin(deg(-20)) };
    expect(signedAimErrorDeg(deg(2), ideal, cueDir)).toBeCloseTo(2);
    expect(signedAimErrorDeg(deg(-1.5), ideal, cueDir)).toBeCloseTo(-1.5);
    const mirrored = { x: Math.cos(deg(20)), y: Math.sin(deg(20)) };
    expect(signedAimErrorDeg(deg(-2), ideal, mirrored)).toBeCloseTo(2);
    // Straight-in: any error makes the cut larger.
    expect(signedAimErrorDeg(deg(-1), ideal, { x: 1, y: 0 })).toBeCloseTo(1);
  });
  it('infers the pocket whose window contains the direction', () => {
    const table = createTableSpec('9ft');
    const pockets = computePockets(table);
    const foot = pockets.find((p) => p.id === 'footLeft');
    if (!foot) throw new Error('no pocket');
    const o = { x: 600, y: 200 };
    const dir = Math.atan2(foot.aim.y - o.y, foot.aim.x - o.x) + deg(0.5);
    const inf = inferPocket(pockets, o, dir, table.ballRadius);
    expect(inf?.pocket.id).toBe('footLeft');
    expect(inf?.inside).toBe(true);
    expect(inf?.offsetRad).toBeCloseTo(deg(0.5));
  });
});

describe('analyzeShot', () => {
  it('finds first contact, direction and aim error from clean tracks', () => {
    const table = createTableSpec('9ft');
    const R = table.ballRadius;
    const foot = computePockets(table).find((p) => p.id === 'footRight');
    if (!foot) throw new Error('no pocket');
    const o = { x: 700, y: -250 };
    const ideal = Math.atan2(foot.aim.y - o.y, foot.aim.x - o.x);
    const err = deg(1.2);
    const cut = deg(25);
    const d = ideal + err; // cue comes from the side where +err is an overcut
    const c = ideal - cut;
    const ghost = { x: o.x - 2 * R * Math.cos(d), y: o.y - 2 * R * Math.sin(d) };
    const cue0 = { x: ghost.x - 600 * Math.cos(c), y: ghost.y - 600 * Math.sin(c) };
    const cueS = [];
    const obS = [];
    for (let k = 1; k <= 40; k++) {
      const t = k / 60;
      const s = 40 * k;
      if (s < 600) cueS.push({ t, x: cue0.x + s * Math.cos(c), y: cue0.y + s * Math.sin(c), streak: null });
      else {
        cueS.push({ t, x: ghost.x, y: ghost.y, streak: null });
        const so = (s - 600) * 0.8;
        if (so > 0) obS.push({ t, x: o.x + so * Math.cos(d), y: o.y + so * Math.sin(d), streak: null });
      }
    }
    const tracks: TrackData[] = [
      { id: 0, rest: cue0, samples: cueS },
      { id: 5, rest: o, samples: obS },
      { id: 9, rest: { x: -500, y: 300 }, samples: [{ t: 0.1, x: -500, y: 300, streak: null }] },
    ];
    const a = analyzeShot(tracks, table, 40);
    expect(a.firstContactBallId).toBe(5);
    expect(a.aim?.firstObjectBallId).toBe(5);
    expect(a.aim?.inferredPocketId).toBe('footRight');
    expect(a.aim?.aimErrorDeg).toBeCloseTo(1.2, 1);
    expect(a.aim?.cutAngleRad).toBeCloseTo(cut, 2);
    expect(a.aim?.cueDistance).toBeCloseTo(600, -1);
  });
  it('reports no contact when only the cue ball moved, and nothing when nothing moved', () => {
    const table = createTableSpec('9ft');
    const moved: TrackData[] = [{ id: 0, rest: { x: 0, y: 0 }, samples: [{ t: 0.1, x: 100, y: 0, streak: null }] }];
    expect(analyzeShot(moved, table, 1).firstContactBallId).toBeNull();
    const still: TrackData[] = [{ id: 0, rest: { x: 0, y: 0 }, samples: [] }];
    const r = analyzeShot(still, table, 0);
    expect(r.firstContactBallId).toBeUndefined();
    expect(r.aim).toBeNull();
  });
});

describe('components', () => {
  it('labels 8-connected blobs with moments and filters noise', () => {
    const w = 20;
    const h = 10;
    const m = new Uint8Array(w * h);
    for (let y = 2; y < 6; y++) for (let x = 2; x < 6; x++) m[y * w + x] = 1;
    m[9 * w + 19] = 1; // isolated noise pixel
    const { mask, count } = majorityFilter(m, w, h);
    expect(count).toBeLessThan(16);
    expect(mask[9 * w + 19]).toBe(0);
    const { components } = labelComponents(m, w, h, { minArea: 2 });
    expect(components).toHaveLength(1);
    const mo = momentsOf(components[0] as (typeof components)[number]);
    expect(mo.cx).toBeCloseTo(3.5);
    expect(mo.cy).toBeCloseTo(3.5);
  });
});
