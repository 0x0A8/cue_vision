import { describe, expect, it } from 'vitest';
import { litePhysicsModel, type PhysicsModel } from '../physics/model.ts';
import { liteMakeModel } from '../make/probability.ts';
import { mulberry32, type Rng } from '../random.ts';
import { createTableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState } from '../types.ts';
import { contactSpeedsMps, frozenRail, liteRecommender, recommend, tipInfo } from './recommend.ts';
import type { RecommendContext } from './types.ts';

const table = createTableSpec('9ft');
const R = table.ballRadius;
const hx = table.length / 2;
const hy = table.width / 2;
const SOLIDS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7];
const STRIPES: readonly BallId[] = [9, 10, 11, 12, 13, 14, 15];
const ball = (id: BallId, x: number, y: number): BallObs => ({ id, x, y, confidence: 1 });

function ctxFor(legal: readonly BallId[], extra: Partial<RecommendContext> = {}): RecommendContext {
  return {
    table,
    legal,
    nextLegal: (p) => ({ legal: legal.filter((b) => b !== p), winsGame: false }),
    sigmaAimDeg: 0.6,
    ...extra,
  };
}

/** Random non-overlapping layout of the given balls. */
function randomRack(rng: Rng, ids: readonly BallId[]): TableState {
  const balls: BallObs[] = [];
  for (const id of ids) {
    for (let tries = 0; tries < 1000; tries++) {
      const x = (rng() * 2 - 1) * (hx - R);
      const y = (rng() * 2 - 1) * (hy - R);
      if (balls.every((b) => Math.hypot(b.x - x, b.y - y) > 2 * R + 1)) {
        balls.push(ball(id, x, y));
        break;
      }
    }
  }
  return { balls };
}

const ALL: readonly BallId[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** An easy layout: the 1 near the left side pocket, the 2 near the foot right corner. */
const easy: TableState = {
  balls: [ball(0, -100, -100), ball(1, 0, 300), ball(2, 900, -350), ball(9, -800, 300)],
};

describe('helpers', () => {
  it('labels tip offsets', () => {
    expect(tipInfo(0.05).label).toBe('center');
    expect(tipInfo(0.4).label).toBe('top');
    expect(tipInfo(-0.6)).toEqual({ offset: -0.6, label: 'bottom' });
  });

  it('merges contact speeds', () => {
    expect(contactSpeedsMps(ctxFor([1]))).toEqual({ soft: 1.2, medium: 2.2, firm: 3.6 });
    expect(contactSpeedsMps(ctxFor([1], { speedsMps: { soft: 1 } })).soft).toBe(1);
  });

  it('detects balls frozen to a rail', () => {
    expect(frozenRail(table, { x: 300, y: hy - R })).toBe('left');
    expect(frozenRail(table, { x: 300, y: -hy + R + 1 })).toBe('right');
    expect(frozenRail(table, { x: hx - R, y: 0 })).toBe('foot');
    expect(frozenRail(table, { x: -hx + R, y: 0 })).toBe('head');
    expect(frozenRail(table, { x: 0, y: 0 })).toBeNull();
    expect(frozenRail(table, { x: 0, y: hy - R })).toBeNull();
  });
});

describe('recommend', () => {
  it('returns up to three sorted, distinct, fully populated recommendations', () => {
    const recs = recommend(easy, ctxFor([1, 2]));
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < recs.length; i++) {
      expect(recs[i - 1]?.score ?? 0).toBeGreaterThanOrEqual(recs[i]?.score ?? 0);
    }
    const keys = recs.map((r) => `${String(r.targetBall)}-${r.pocket}`);
    expect(new Set(keys).size).toBe(keys.length);
    const top = recs[0];
    if (top === undefined) return;
    expect([1, 2]).toContain(top.targetBall);
    expect(top.aimLine.from).toEqual({ x: -100, y: -100 });
    expect(top.aimLine.to).toEqual(top.ghost);
    expect(top.cuePath[0]).toEqual(top.ghost);
    expect(top.pMake).toBeGreaterThan(0);
    expect(top.score).toBeCloseTo(
      top.pMake * (1 + 0.6 * top.leaveBestP) - top.pMake * top.scratchRisk,
      12,
    );
    expect(top.reasoning.length).toBeGreaterThan(20);
    expect(top.speed.mps).toBe({ soft: 1.2, medium: 2.2, firm: 3.6 }[top.speed.class]);
    expect(top.cutAngleDeg).toBeGreaterThanOrEqual(0);
    expect(top.strike.tipOffset).toBe(top.tip.offset);
    expect(liteRecommender.recommend(easy, ctxFor([1, 2]))).toEqual(recs);
  });

  it('breaks exact ties by ball id, then pocket order', () => {
    // Mirror-symmetric layout: the 1 and the 2 mirror each other across the long axis, so
    // their shots (and the left/right pocket pairs) score identically.
    const sym: TableState = { balls: [ball(0, -600, 0), ball(1, 200, 250), ball(2, 200, -250)] };
    const recs = recommend(
      sym,
      ctxFor([2, 1], { maxResults: 12, nextLegal: () => ({ legal: [], winsGame: false }) }),
    );
    const first = recs[0];
    const second = recs[1];
    expect(first?.score).toBe(second?.score);
    expect(first?.targetBall).toBe(1);
    expect(second?.targetBall).toBe(2);
    const line: TableState = { balls: [ball(0, 1000, 0), ball(1, 300, 0)] };
    const pair = recommend(
      line,
      ctxFor([1], { maxResults: 12, nextLegal: () => ({ legal: [], winsGame: false }) }),
    );
    const sides = pair.filter((r) => r.pocket === 'sideLeft' || r.pocket === 'sideRight');
    expect(sides.map((r) => r.pocket)).toEqual(['sideLeft', 'sideRight']);
    expect(sides[0]?.score).toBe(sides[1]?.score);
  });

  it('is deterministic', () => {
    const state = randomRack(mulberry32(99), ALL);
    expect(recommend(state, ctxFor(SOLIDS))).toEqual(recommend(state, ctxFor(SOLIDS)));
  });

  it('returns nothing without a cue ball and skips the cue, duplicates and absent balls', () => {
    expect(recommend({ balls: easy.balls.filter((b) => b.id !== 0) }, ctxFor([1]))).toEqual([]);
    const recs = recommend(easy, ctxFor([0, 1, 1, 13], { maxResults: 10 }));
    expect(recs.every((r) => r.targetBall === 1)).toBe(true);
    expect(recs.length).toBeGreaterThan(1);
  });

  it('values a winning shot at bestNextP = 1 and an empty next set at 0', () => {
    const win = recommend(easy, {
      ...ctxFor([1]),
      nextLegal: () => ({ legal: [], winsGame: true }),
    });
    expect(win[0]?.leaveBestP).toBe(1);
    expect(win[0]?.reasoning).toContain('Wins the game.');
    const none = recommend(easy, {
      ...ctxFor([1]),
      nextLegal: () => ({ legal: [], winsGame: false }),
    });
    expect(none[0]?.leaveBestP).toBe(0);
    const nothing = recommend(easy, {
      ...ctxFor([1]),
      nextLegal: () => ({ legal: [13], winsGame: false }),
    });
    expect(nothing[0]?.reasoning).toContain('no clear next shot');
  });

  it('applies γ, λ and a custom make model', () => {
    const g0 = recommend(easy, ctxFor([1, 2], { gamma: 0 }));
    for (const r of g0) expect(r.score).toBeCloseTo(r.pMake * (1 - r.scratchRisk), 12);
    const viaModel = recommend(
      easy,
      ctxFor([1, 2], { model: { physics: litePhysicsModel, make: liteMakeModel } }),
    );
    expect(viaModel.map((r) => r.pMake)).toEqual(
      recommend(easy, ctxFor([1, 2])).map((r) => r.pMake),
    );
    const withFloor0 = recommend(easy, ctxFor([1], { make: { sigmaFloorRad: 0 } }));
    expect(withFloor0[0]?.pMake).toBeGreaterThan(recommend(easy, ctxFor([1]))[0]?.pMake ?? 1);
  });

  it('penalises scratches and down-weights kisses through the physics interface', () => {
    const scratching: PhysicsModel = {
      ...litePhysicsModel,
      strikeCueBall: (input) => ({
        points: [input.ghost],
        rest: null,
        scratched: true,
        pocketId: 'footLeft',
        kissedBallId: null,
        cushions: 0,
        contact: null,
      }),
    };
    const s = recommend(easy, ctxFor([1], { model: { physics: scratching, make: liteMakeModel } }));
    expect(s[0]?.scratchRisk).toBe(1);
    expect(s[0]?.leaveBestP).toBe(0);
    expect(s[0]?.score).toBeCloseTo(0, 12);
    expect(s[0]?.reasoning).toContain('scratch');
    const kissing: PhysicsModel = {
      ...litePhysicsModel,
      strikeCueBall: (input) => ({
        points: [input.ghost],
        rest: input.ghost,
        scratched: false,
        pocketId: null,
        kissedBallId: 9,
        cushions: 0,
        contact: null,
      }),
    };
    const winsCtx = { nextLegal: () => ({ legal: [], winsGame: true }) };
    const k = recommend(easy, {
      ...ctxFor([1], { model: { physics: kissing, make: liteMakeModel } }),
      ...winsCtx,
    });
    expect(k[0]?.leaveBestP).toBe(0.5);
    expect(k[0]?.kissedBallId).toBe(9);
    const kissText = recommend(
      easy,
      ctxFor([1], { model: { physics: kissing, make: liteMakeModel } }),
    );
    expect(kissText[0]?.reasoning).toContain('run into the 9');
  });

  it('drops speed classes whose object ball would not reach the pocket', () => {
    const weak: PhysicsModel = { ...litePhysicsModel, objectBallReach: (v) => v > 1500 };
    const recs = recommend(
      easy,
      ctxFor([1, 2], { model: { physics: weak, make: liteMakeModel }, maxResults: 12 }),
    );
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.every((r) => r.speed.class !== 'soft')).toBe(true);
    const none: PhysicsModel = { ...litePhysicsModel, objectBallReach: () => false };
    expect(
      recommend(easy, ctxFor([1, 2], { model: { physics: none, make: liteMakeModel } })),
    ).toEqual([]);
  });

  it('never recommends an illegal ball (500 random racks × group states)', () => {
    const rng = mulberry32(31337);
    const groups: readonly (readonly BallId[])[] = [SOLIDS, STRIPES, [...SOLIDS, ...STRIPES], [8]];
    for (let i = 0; i < 500; i++) {
      const count = 2 + Math.floor(rng() * 15);
      const ids = ALL.slice(0, count + 1);
      const state = randomRack(rng, ids);
      const group = groups[i % groups.length] ?? SOLIDS;
      const onTable = new Set(state.balls.map((b) => b.id));
      const remaining = group.filter((b) => onTable.has(b));
      const legal: readonly BallId[] = remaining.length > 0 ? remaining : [8];
      const recs = recommend(state, ctxFor(legal));
      expect(recs.length).toBeLessThanOrEqual(3);
      for (const r of recs) {
        expect(legal).toContain(r.targetBall);
        expect(onTable.has(r.targetBall)).toBe(true);
        expect(r.pMake).toBeGreaterThan(0);
      }
      for (let j = 1; j < recs.length; j++) {
        expect(recs[j - 1]?.score ?? 0).toBeGreaterThanOrEqual(recs[j]?.score ?? 0);
      }
    }
  }, 30_000); // ~7 s under coverage on CI runners

  it('recommends a full rack in under 150 ms', () => {
    const state = randomRack(mulberry32(4242), ALL);
    recommend(state, ctxFor(SOLIDS)); // warm-up (JIT)
    let worst = 0;
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      recommend(randomRack(mulberry32(100 + i), ALL), ctxFor(SOLIDS));
      worst = Math.max(worst, performance.now() - t0);
    }
    console.log(`recommend(): full rack, worst of 5 = ${worst.toFixed(1)} ms`);
    expect(worst).toBeLessThan(150);
  });
});
