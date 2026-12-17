import { insideBallRegion, tableGeometry } from '../geometry/tableGeometry.ts';
import { angleBetween } from '../geometry/vec2.ts';
import type { Pocket, PocketId } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState } from '../types.ts';
import { ghostGeometry, type GhostGeometry } from './ghost.ts';
import { firstBlocker } from './paths.ts';
import { evaluateMake, type MakeEval, type MakeModel, type MakeOptions } from './probability.ts';

export type ShotFailure =
  | 'blocked-cue'
  | 'blocked-object'
  | 'cut-too-thin'
  | 'bad-approach'
  | 'ghost-off-table'
  | 'no-cue-ball'
  /** Cue ball already sitting on the ghost position (or object on the aim point). */
  | 'degenerate';

export interface ShotEval {
  readonly objectId: BallId;
  readonly pocketId: PocketId;
  readonly geometry: GhostGeometry | null;
  /** Approach angle ψ, radians (from the object ball to the pocket aim point). */
  readonly approachAngle: number;
  readonly pMake: number;
  readonly failure: ShotFailure | null;
  /** The ball in the way, for 'blocked-cue' and 'blocked-object'. */
  readonly blockedBy?: BallId;
  /** Make-model details when the geometry was scored. */
  readonly make: MakeEval | null;
}

export interface MakeParams extends MakeOptions {
  /** Shooter aim error σ_aim (cue direction), radians. */
  readonly sigmaAimRad: number;
  /** Replaces the lite make model (the options above are then ignored). */
  readonly model?: MakeModel;
}

function findBall(state: TableState, id: BallId): BallObs | undefined {
  for (const b of state.balls) if (b.id === id) return b;
  return undefined;
}

/**
 * Full evaluation of potting `objectId` in `pocket` from the current layout (SPEC §7.1-7.2):
 * ghost geometry, cut and approach limits, ghost-on-table, both swept paths, then P(make).
 * Throws if the object ball is not on the table (a caller bug).
 */
export function evaluateShot(
  table: TableSpec,
  state: TableState,
  objectId: BallId,
  pocket: Pocket,
  params: MakeParams,
): ShotEval {
  const object = findBall(state, objectId);
  if (object === undefined || objectId === 0) {
    throw new Error(`object ball ${String(objectId)} is not on the table`);
  }
  const r = table.ballRadius;
  const psi = angleBetween(
    { x: pocket.aim.x - object.x, y: pocket.aim.y - object.y },
    { x: -pocket.inward.x, y: -pocket.inward.y },
  );
  const fail = (failure: ShotFailure, geometry: GhostGeometry | null, make: MakeEval | null) => ({
    objectId,
    pocketId: pocket.id,
    geometry,
    approachAngle: psi,
    pMake: 0,
    failure,
    make,
  });
  const cue = findBall(state, 0);
  if (cue === undefined) return fail('no-cue-ball', null, null);
  const geometry = ghostGeometry(cue, object, pocket.aim, r);
  if (geometry === null) return fail('degenerate', null, null);
  const shot = { geometry, pocket };
  const make =
    params.model === undefined
      ? evaluateMake(shot, table, params.sigmaAimRad, params)
      : params.model.evaluate(shot, table, params.sigmaAimRad);
  if (make.failure !== null) return fail(make.failure, geometry, make);
  if (!insideBallRegion(tableGeometry(table), geometry.ghost)) {
    return fail('ghost-off-table', geometry, make);
  }
  const cueBlocker = firstBlocker(cue, geometry.ghost, state.balls, 2 * r, 0, objectId);
  if (cueBlocker !== null) return { ...fail('blocked-cue', geometry, make), blockedBy: cueBlocker };
  const objBlocker = firstBlocker(object, pocket.aim, state.balls, 2 * r, 0, objectId);
  if (objBlocker !== null) {
    return { ...fail('blocked-object', geometry, make), blockedBy: objBlocker };
  }
  return {
    objectId,
    pocketId: pocket.id,
    geometry,
    approachAngle: psi,
    pMake: make.pMake,
    failure: null,
    make,
  };
}

export interface BestShot {
  readonly p: number;
  /** The highest-P shot, or null when nothing is makeable. */
  readonly best: ShotEval | null;
}

/**
 * max P(make) over the legal balls on the table × the six pockets. Ties keep the first in
 * (legal order, pocket order). σ is in degrees here because callers sit at the stats boundary.
 */
export function bestShotProbability(
  table: TableSpec,
  state: TableState,
  legal: readonly BallId[],
  sigmaAimDeg: number,
  params: Omit<MakeParams, 'sigmaAimRad'> = {},
): BestShot {
  const full: MakeParams = { ...params, sigmaAimRad: (sigmaAimDeg * Math.PI) / 180 };
  const { pockets } = tableGeometry(table);
  let best: ShotEval | null = null;
  for (const id of legal) {
    if (id === 0 || findBall(state, id) === undefined) continue;
    for (const pocket of pockets) {
      const ev = evaluateShot(table, state, id, pocket, full);
      if (ev.pMake > (best?.pMake ?? 0)) best = ev;
    }
  }
  return { p: best?.pMake ?? 0, best };
}
