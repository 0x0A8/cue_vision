import { tableGeometry } from '../geometry/tableGeometry.ts';
import {
  bestShotProbability,
  evaluateShot,
  type MakeParams,
  type ShotEval,
} from '../make/evaluate.ts';
import {
  DEFAULT_CONTACT_SPEEDS_MPS,
  SHOT_OPTIONS,
  SPEED_CLASSES,
  type SpeedClass,
} from '../physics/constants.ts';
import { litePhysicsModel, type CueTrajectory, type PhysicsModel } from '../physics/model.ts';
import type { StrikePlan } from '../physics/motion1d.ts';
import type { CushionId } from '../table/cushions.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState, Vec2 } from '../types.ts';
import { reasoningText, type LeaveSummary, type RailName } from './reasoning.ts';
import type { NextLegal, Recommendation, RecommendContext, Recommender, TipInfo } from './types.ts';

export const DEFAULT_GAMMA = 0.6;
export const DEFAULT_LAMBDA = 1;
/** Strike-speed multipliers for robustness sampling (SPEC §7.3). */
export const SPEED_SAMPLES: readonly number[] = [0.85, 1, 1.15];
/** A leave whose cue path ends on another ball counts half (its position is uncertain). */
export const KISS_LEAVE_WEIGHT = 0.5;
const FROZEN_TOLERANCE_MM = 1.5;
const RAD_TO_DEG = 180 / Math.PI;

export function tipInfo(offset: number): TipInfo {
  const label = Math.abs(offset) < 0.1 ? 'center' : offset > 0 ? 'top' : 'bottom';
  return { offset, label };
}

export function contactSpeedsMps(ctx: RecommendContext): Readonly<Record<SpeedClass, number>> {
  return { ...DEFAULT_CONTACT_SPEEDS_MPS, ...ctx.speedsMps };
}

const RAIL_NAMES: Readonly<Record<CushionId, RailName>> = {
  head: 'head',
  foot: 'foot',
  leftHead: 'left',
  leftFoot: 'left',
  rightHead: 'right',
  rightFoot: 'right',
};

/** The rail a ball is frozen to (centre within 1.5 mm of the cushion contact line), if any. */
export function frozenRail(table: TableSpec, p: Vec2): RailName | null {
  for (const rail of tableGeometry(table).rails) {
    const dist = (p.x - rail.a.x) * rail.inward.x + (p.y - rail.a.y) * rail.inward.y;
    const lateral = (p.x - rail.a.x) * rail.tangent.x + (p.y - rail.a.y) * rail.tangent.y;
    if (Math.abs(dist) <= FROZEN_TOLERANCE_MM && lateral >= 0 && lateral <= rail.length) {
      return RAIL_NAMES[rail.id];
    }
  }
  return null;
}

interface Setup {
  readonly table: TableSpec;
  readonly physics: PhysicsModel;
  readonly makeParams: MakeParams;
  readonly leaveParams: Omit<MakeParams, 'sigmaAimRad'>;
  readonly sigmaAimDeg: number;
  readonly gamma: number;
  readonly lambda: number;
  readonly speeds: Readonly<Record<SpeedClass, number>>;
}

function setup(ctx: RecommendContext): Setup {
  const leaveParams: Omit<MakeParams, 'sigmaAimRad'> = {
    ...ctx.make,
    ...(ctx.model === undefined ? {} : { model: ctx.model.make }),
  };
  return {
    table: ctx.table,
    physics: ctx.model?.physics ?? litePhysicsModel,
    makeParams: { ...leaveParams, sigmaAimRad: ctx.sigmaAimDeg / RAD_TO_DEG },
    leaveParams,
    sigmaAimDeg: ctx.sigmaAimDeg,
    gamma: ctx.gamma ?? DEFAULT_GAMMA,
    lambda: ctx.lambda ?? DEFAULT_LAMBDA,
    speeds: contactSpeedsMps(ctx),
  };
}

interface LeaveSample {
  readonly p: number;
  readonly best: ShotEval | null;
}

function leaveValue(
  s: Setup,
  others: readonly BallObs[],
  rest: Vec2,
  next: NextLegal,
): LeaveSample {
  if (next.winsGame) return { p: 1, best: null };
  const leaveState: TableState = {
    balls: [...others, { id: 0, x: rest.x, y: rest.y, confidence: 1 }],
  };
  return bestShotProbability(s.table, leaveState, next.legal, s.sigmaAimDeg, s.leaveParams);
}

interface OptionResult {
  readonly scratchRisk: number;
  readonly leaveBestP: number;
  readonly nominal: CueTrajectory;
  readonly nominalLeave: LeaveSample | null;
}

function sampleOption(
  s: Setup,
  cue: Vec2,
  ev: ShotEval & { readonly geometry: NonNullable<ShotEval['geometry']> },
  plan: StrikePlan,
  others: readonly BallObs[],
  next: NextLegal,
): OptionResult {
  let scratches = 0;
  let leaveSum = 0;
  let nominal: CueTrajectory | null = null;
  let nominalLeave: LeaveSample | null = null;
  for (const m of SPEED_SAMPLES) {
    const traj = s.physics.strikeCueBall(
      {
        cue,
        ghost: ev.geometry.ghost,
        objectDir: ev.geometry.objectDir,
        strikeSpeed: plan.strikeSpeed * m,
        tipOffset: plan.tipOffset,
      },
      s.table,
      others,
    );
    let leave: LeaveSample | null = null;
    // rest is null exactly when the cue ball went into a pocket.
    if (traj.rest === null) scratches++;
    else {
      leave = leaveValue(s, others, traj.rest, next);
      leaveSum += leave.p * (traj.kissedBallId === null ? 1 : KISS_LEAVE_WEIGHT);
    }
    if (m === 1) {
      nominal = traj;
      nominalLeave = leave;
    }
  }
  /* v8 ignore next */
  if (nominal === null) throw new Error('SPEED_SAMPLES must contain 1');
  const n = SPEED_SAMPLES.length;
  return {
    scratchRisk: scratches / n,
    leaveBestP: scratches === n ? 0 : leaveSum / (n - scratches),
    nominal,
    nominalLeave,
  };
}

function summariseLeave(r: OptionResult, next: NextLegal): LeaveSummary {
  if (next.winsGame) return { kind: 'wins' };
  if (r.nominal.rest === null) return { kind: 'scratch' };
  if (r.nominal.kissedBallId !== null) return { kind: 'kiss', ballId: r.nominal.kissedBallId };
  if (next.legal.length === 0) return { kind: 'none' };
  const best = r.nominalLeave?.best ?? null;
  if (best === null || best.geometry === null) return { kind: 'nothing' };
  return {
    kind: 'shot',
    ballId: best.objectId,
    cutDeg: best.geometry.cutAngle * RAD_TO_DEG,
    p: best.pMake,
  };
}

function findBall(state: TableState, id: BallId): BallObs | undefined {
  return state.balls.find((b) => b.id === id);
}

/** Sort order: score, then P(make), then ball id, then pocket order. Deterministic. */
function compareRecs(pocketOrder: (id: Recommendation['pocket']) => number) {
  return (a: Recommendation, b: Recommendation): number =>
    b.score - a.score ||
    b.pMake - a.pMake ||
    a.targetBall - b.targetBall ||
    pocketOrder(a.pocket) - pocketOrder(b.pocket);
}

/**
 * Top (ball, pocket) recommendations for the shooter (SPEC §7.4). For each legal ball, pocket
 * and option (stun/follow/draw × soft/medium/firm):
 *   score = P · (1 + γ · leaveBestP) − λ · P · scratchRisk.
 * Each (ball, pocket) keeps its best option; results are sorted by score, ties by higher P.
 * Returns [] without a cue ball (use recommendBallInHand).
 */
export function recommend(state: TableState, ctx: RecommendContext): Recommendation[] {
  const cue = findBall(state, 0);
  if (cue === undefined) return [];
  const s = setup(ctx);
  const { pockets } = tableGeometry(s.table);
  const out: Recommendation[] = [];
  const seen = new Set<BallId>();
  for (const target of ctx.legal) {
    if (target === 0 || seen.has(target)) continue;
    seen.add(target);
    const object = findBall(state, target);
    if (object === undefined) continue;
    const others = state.balls.filter((b) => b.id !== 0 && b.id !== target);
    let next: NextLegal | null = null;
    for (const pocket of pockets) {
      const ev = evaluateShot(s.table, state, target, pocket, s.makeParams);
      const geometry = ev.geometry;
      if (ev.pMake <= 0 || geometry === null) continue;
      next ??= ctx.nextLegal(target);
      const shot = { ...ev, geometry };
      let best: Recommendation | null = null;
      for (const speedClass of SPEED_CLASSES) {
        const mps = s.speeds[speedClass];
        const vc = mps * 1000;
        const objectSpeed = vc * Math.cos(geometry.cutAngle);
        if (!s.physics.objectBallReach(objectSpeed, geometry.objectDistance, s.table)) continue;
        for (const option of SHOT_OPTIONS) {
          const plan = s.physics.planStrike(option, vc, geometry.cueDistance, s.table);
          const r = sampleOption(s, cue, shot, plan, others, next);
          const score =
            ev.pMake * (1 + s.gamma * r.leaveBestP) - s.lambda * ev.pMake * r.scratchRisk;
          if (best !== null && score <= best.score) continue;
          const tip = tipInfo(plan.tipOffset);
          const cutAngleDeg = geometry.cutAngle * RAD_TO_DEG;
          best = {
            targetBall: target,
            pocket: pocket.id,
            ghost: geometry.ghost,
            aimLine: { from: { x: cue.x, y: cue.y }, to: geometry.ghost },
            objectLine: { from: { x: object.x, y: object.y }, to: pocket.aim },
            cuePath: r.nominal.points,
            cueRest: r.nominal.rest,
            tip,
            speed: { class: speedClass, mps },
            option,
            pMake: ev.pMake,
            scratchRisk: r.scratchRisk,
            leaveBestP: r.leaveBestP,
            score,
            cutAngleDeg,
            kissedBallId: r.nominal.kissedBallId,
            reasoning: reasoningText({
              cutDeg: cutAngleDeg,
              pocketId: pocket.id,
              objectDistance: geometry.objectDistance,
              frozenRail: frozenRail(s.table, object),
              speed: speedClass,
              option,
              tip: tip.label,
              leave: summariseLeave(r, next),
              scratchRisk: r.scratchRisk,
            }),
            strike: plan,
          };
        }
      }
      if (best !== null) out.push(best);
    }
  }
  const order = (id: Recommendation['pocket']): number => pockets.findIndex((p) => p.id === id);
  out.sort(compareRecs(order));
  return out.slice(0, ctx.maxResults ?? 3);
}

export const liteRecommender: Recommender = { recommend };
