import type { PocketId } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, BallPos, Vec2 } from '../types.ts';
import type { ShotOption } from './constants.ts';
import {
  contactState,
  objectBallReach,
  planStrike,
  straightTravel,
  type ContactState,
  type StrikePlan,
} from './motion1d.ts';
import { simulateBall } from './simulate.ts';

export interface StrikeInput {
  /** Cue ball centre at address. */
  readonly cue: Vec2;
  /** Cue ball centre at contact (the ghost ball). */
  readonly ghost: Vec2;
  /** Unit direction the object ball is sent (line of centres at contact). */
  readonly objectDir: Vec2;
  /** Cue ball speed off the tip, mm/s. */
  readonly strikeSpeed: number;
  /** Vertical tip offset b, fraction of R. */
  readonly tipOffset: number;
}

export interface CueTrajectory {
  /** Cue ball path after contact, starting at the ghost. If contact is never reached, cue → rest. */
  readonly points: readonly Vec2[];
  /** Where the cue ball stops (or stopped on a kiss / the cushion limit); null when scratched. */
  readonly rest: Vec2 | null;
  readonly scratched: boolean;
  readonly pocketId: PocketId | null;
  readonly kissedBallId: BallId | null;
  readonly cushions: number;
  /** Speed and spin at contact (mm/s); null if the cue ball stops before reaching the ghost. */
  readonly contact: ContactState | null;
}

/** Replaceable physics model (SPEC §3). Speeds in mm/s, distances in mm. */
export interface PhysicsModel {
  /** Tip offset and strike speed for an option at a given contact speed and cue travel. */
  planStrike(
    option: ShotOption,
    contactSpeed: number,
    cueDistance: number,
    table: TableSpec,
  ): StrikePlan;
  /** Cue ball path for a strike; `obstacles` excludes the cue ball and the object ball. */
  strikeCueBall(input: StrikeInput, table: TableSpec, obstacles: readonly BallPos[]): CueTrajectory;
  /** Does the object ball, leaving at this speed, reach a pocket `distance` away? */
  objectBallReach(speedAfterContact: number, distance: number, table: TableSpec): boolean;
}

/**
 * Cue ball path for a strike: 1D travel to contact, equal-mass frictionless collision (the
 * cue ball keeps the tangential velocity v_c·sinφ·t̂ and all its spin w_c·d̂), then the 2D
 * event loop.
 */
export function strikeCueBall(
  input: StrikeInput,
  table: TableSpec,
  obstacles: readonly BallPos[],
): CueTrajectory {
  const { cue, ghost, objectDir: u } = input;
  const dx = ghost.x - cue.x;
  const dy = ghost.y - cue.y;
  const dist = Math.hypot(dx, dy);
  const d = { x: dx / dist, y: dy / dist };
  const contact = contactState(input.strikeSpeed, input.tipOffset, dist, table);
  if (contact === null) {
    const travel = straightTravel(input.strikeSpeed, input.tipOffset, table);
    const rest = { x: cue.x + d.x * travel, y: cue.y + d.y * travel };
    return {
      points: [cue, rest],
      rest,
      scratched: false,
      pocketId: null,
      kissedBallId: null,
      cushions: 0,
      contact: null,
    };
  }
  const cosPhi = Math.min(1, Math.max(0, d.x * u.x + d.y * u.y));
  const v = { x: contact.speed * (d.x - cosPhi * u.x), y: contact.speed * (d.y - cosPhi * u.y) };
  const w = { x: contact.spin * d.x, y: contact.spin * d.y };
  const run = simulateBall(table, { p: ghost, v, w }, obstacles);
  const scratched = run.stop === 'pocket';
  return {
    points: run.points,
    rest: scratched ? null : run.end.p,
    scratched,
    pocketId: run.pocketId,
    kissedBallId: run.hitBallId,
    cushions: run.cushions,
    contact,
  };
}

export const litePhysicsModel: PhysicsModel = {
  planStrike,
  strikeCueBall,
  objectBallReach,
};
