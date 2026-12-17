import { insideBallRegion, tableGeometry } from '../geometry/tableGeometry.ts';
import { angleBetween, normalize, rotate, sub } from '../geometry/vec2.ts';
import { firstBlocker } from '../make/paths.ts';
import {
  approachAngle,
  DEFAULT_SIGMA_FLOOR_RAD,
  effectiveObjectDistance,
  type MakeOptions,
} from '../make/probability.ts';
import { effectiveHalfWindow } from '../make/windows.ts';
import { objectBallReach } from '../physics/motion1d.ts';
import { simulateBall } from '../physics/simulate.ts';
import { gaussian, type Rng } from '../random.ts';
import type { Recommendation } from '../recommend/types.ts';
import { getPocket, type PocketId } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, BallObs, TableState, Vec2 } from '../types.ts';

/**
 * Sim Mode's "Play shot": a stochastic execution of a recommendation with the same physics.
 * - The cue direction gets an aim error Δ ~ N(0, σ_aim); the strike speed a jitter ~ N(1, 5%).
 * - The cue ball is simulated from address; the first ball it touches is the one it hits, at
 *   the real contact point, so the object direction error follows from the geometry (and a
 *   throw/roll-off noise ~ N(0, σ_floor) is added, matching the make model).
 * - The object ball drops if its line falls inside a pocket's window (same w_eff and θ_tol as
 *   the make model), it reaches, and its path is clear. Otherwise it travels with friction and
 *   cushions and stops; if it still reaches a pocket mouth it rattles and stays in the jaws
 *   (no lucky pots, so the made fraction matches P(make)).
 * - Final positions are nudged apart so no two balls overlap.
 */

export interface ExecuteOptions {
  /** Relative standard deviation of the strike speed (default 0.05). */
  readonly speedJitter?: number;
  /** Make-model options (noise floor, windows) so execution matches P(make). */
  readonly make?: MakeOptions;
}

export interface ExecuteResult {
  readonly after: TableState;
  readonly pocketed: BallId[];
  readonly scratched: boolean;
  /** First ball the cue ball touched (null on a complete miss). */
  readonly firstContact: BallId | null;
  /** Sampled aim error, radians. */
  readonly aimErrorRad: number;
}

const OVERLAP_GAP_MM = 0.5;

/** The pocket whose window the object line falls in (nearest first), or null. */
export function pocketForLine(
  table: TableSpec,
  balls: readonly BallObs[],
  objectId: BallId,
  from: Vec2,
  dir: Vec2,
  speed: number,
  make: MakeOptions = {},
): PocketId | null {
  const geom = tableGeometry(table);
  const r = geom.ballRadius;
  let best: PocketId | null = null;
  let bestDist = Infinity;
  for (const pocket of geom.pockets) {
    const toAim = sub(pocket.aim, from);
    const dist = Math.hypot(toAim.x, toAim.y);
    const halfWindow = effectiveHalfWindow(pocket, approachAngle(dir, pocket), r, make.windows);
    if (halfWindow <= 0 || dist >= bestDist) continue;
    const thetaTol = Math.atan2(halfWindow, effectiveObjectDistance(dist, r));
    if (angleBetween(dir, toAim) > thetaTol) continue;
    if (!objectBallReach(speed, dist, table)) continue;
    if (firstBlocker(from, pocket.aim, balls, 2 * r, 0, objectId) !== null) continue;
    best = pocket.id;
    bestDist = dist;
  }
  return best;
}

/** Push each moved ball out of any overlap, keeping it on the table. */
export function separateBalls(
  table: TableSpec,
  balls: BallObs[],
  moved: ReadonlySet<BallId>,
): BallObs[] {
  const geom = tableGeometry(table);
  const minD = 2 * geom.ballRadius;
  const out = [...balls];
  for (let iter = 0; iter < 16; iter++) {
    let changed = false;
    for (let i = 0; i < out.length; i++) {
      const m = out[i];
      if (m === undefined || !moved.has(m.id)) continue;
      let { x, y } = m;
      for (const o of out) {
        if (o.id === m.id) continue;
        const dx = x - o.x;
        const dy = y - o.y;
        const d = Math.hypot(dx, dy);
        if (d >= minD) continue;
        const ux = d > 1e-9 ? dx / d : x <= 0 ? 1 : -1;
        const uy = d > 1e-9 ? dy / d : 0;
        x = o.x + ux * (minD + OVERLAP_GAP_MM);
        y = o.y + uy * (minD + OVERLAP_GAP_MM);
        changed = true;
      }
      if (!insideBallRegion(geom, { x, y })) {
        x = Math.max(-geom.halfX, Math.min(geom.halfX, x));
        y = Math.max(-geom.halfY, Math.min(geom.halfY, y));
      }
      out[i] = { ...m, x, y };
    }
    if (!changed) break;
  }
  return out;
}

export function executeShot(
  table: TableSpec,
  state: TableState,
  rec: Recommendation,
  sigmaAimDeg: number,
  rng: Rng,
  options: ExecuteOptions = {},
): ExecuteResult {
  const cue = state.balls.find((b) => b.id === 0);
  if (cue === undefined) throw new Error('executeShot needs a cue ball on the table');
  const geom = tableGeometry(table);
  const r = geom.ballRadius;
  const sigmaFloor = options.make?.sigmaFloorRad ?? DEFAULT_SIGMA_FLOOR_RAD;
  const aimErrorRad = gaussian(rng, 0, (sigmaAimDeg * Math.PI) / 180);
  const dir = rotate(normalize(sub(rec.ghost, cue)), aimErrorRad);
  const jitter = Math.min(1.2, Math.max(0.8, gaussian(rng, 1, options.speedJitter ?? 0.05)));
  const v0 = rec.strike.strikeSpeed * jitter;
  const w0 = 2.5 * rec.strike.tipOffset * v0;
  const others = state.balls.filter((b) => b.id !== 0);
  const approach = simulateBall(
    table,
    { p: cue, v: { x: dir.x * v0, y: dir.y * v0 }, w: { x: dir.x * w0, y: dir.y * w0 } },
    others,
  );

  const pocketed: BallId[] = [];
  const moved = new Set<BallId>([0]);
  let balls: BallObs[] = [...others];
  let scratched = approach.stop === 'pocket';
  let cueEnd: Vec2 = approach.end.p;
  const firstContact = approach.hitBallId;
  const target = others.find((b) => b.id === firstContact);

  if (target !== undefined) {
    const contact = approach.end;
    const line = rotate(normalize(sub(target, contact.p)), gaussian(rng, 0, sigmaFloor));
    const vn = Math.max(0, contact.v.x * line.x + contact.v.y * line.y);
    const rest = others.filter((b) => b.id !== target.id);
    // Object ball.
    const into = pocketForLine(table, others, target.id, target, line, vn, options.make);
    if (into !== null) {
      pocketed.push(target.id);
      balls = rest;
    } else {
      const run = simulateBall(
        table,
        { p: target, v: { x: line.x * vn, y: line.y * vn }, w: { x: 0, y: 0 } },
        rest,
      );
      let end = run.end.p;
      if (run.pocketId !== null) {
        // A missed ball does not drop (SPEC: it travels and stops): it rattles in the jaws.
        const pocket = getPocket(geom.pockets, run.pocketId);
        end = { x: pocket.mouth.x + pocket.inward.x * r, y: pocket.mouth.y + pocket.inward.y * r };
      }
      moved.add(target.id);
      balls = [...rest, { ...target, x: end.x, y: end.y }];
    }
    // Cue ball after contact: tangential velocity, spin kept.
    const cueRun = simulateBall(
      table,
      {
        p: contact.p,
        v: { x: contact.v.x - vn * line.x, y: contact.v.y - vn * line.y },
        w: contact.w,
      },
      rest,
    );
    scratched = cueRun.stop === 'pocket';
    cueEnd = cueRun.end.p;
  }

  if (!scratched) balls.push({ id: 0, x: cueEnd.x, y: cueEnd.y, confidence: 1 });
  return {
    after: { balls: separateBalls(table, balls, moved) },
    pocketed,
    scratched,
    firstContact,
    aimErrorRad,
  };
}
