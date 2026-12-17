/**
 * Test fixture builders: compact rack scripts expanded into ShotFacts / GameFacts, plus a
 * deterministic best-P function keyed on tagged table states. Used by the stats tests only.
 */
import type {
  AimMeasurement,
  FoulKind,
  GameEndReason,
  GameFacts,
  GameFormat,
  PlayerId,
  ShotFacts,
  ShotType,
  TeamId,
} from '../../records.ts';
import { createTableSpec } from '../../table/spec.ts';
import type { BallId, BallObs, TableState } from '../../types.ts';
import type { BestPFn, StatsContext } from '../types.ts';

export const OPEN: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
export const SOLIDS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7];
export const STRIPES: readonly BallId[] = [9, 10, 11, 12, 13, 14, 15];
export const ALL: readonly BallId[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** Where grid() puts its first ball (the cue ball when listed first). */
export const GRID_ORIGIN = { x: -500, y: -300 } as const;

export function ball(id: BallId, x: number, y: number): BallObs {
  return { id, x, y, confidence: 1 };
}

export function table(...balls: readonly BallObs[]): TableState {
  return { balls };
}

/**
 * Balls on a square grid, five per row, `spacing` mm apart, starting at GRID_ORIGIN.
 * Every ball's nearest neighbour is exactly `spacing` away.
 */
export function grid(ids: readonly BallId[], spacing: number): TableState {
  return table(
    ...ids.map((id, i) =>
      ball(id, GRID_ORIGIN.x + (i % 5) * spacing, GRID_ORIGIN.y + Math.floor(i / 5) * spacing),
    ),
  );
}

/** All balls except the given ones. */
export function without(ids: readonly BallId[], removed: readonly BallId[]): BallId[] {
  return ids.filter((id) => !removed.includes(id));
}

const P = new WeakMap<TableState, number>();

/** A copy of the state that fakeBestP scores as `p`. */
export function tagP(state: TableState, p: number): TableState {
  const copy = table(...state.balls);
  P.set(copy, p);
  return copy;
}

/** Deterministic best P: the tag of the state, 0 for untagged states. */
export const fakeBestP: BestPFn = (state) => P.get(state) ?? 0;

export const ctx: StatsContext = { bestP: fakeBestP, table: createTableSpec('9ft') };

export interface GameSpec {
  readonly id: string;
  readonly sessionId: string;
  readonly index?: number;
  readonly format: GameFormat;
  readonly playerIds: readonly PlayerId[];
  readonly teams?: { readonly A: readonly PlayerId[]; readonly B: readonly PlayerId[] };
  readonly breakerId: PlayerId;
  readonly winnerIds: readonly PlayerId[];
  readonly endReason?: GameEndReason;
  readonly startedAt: number;
  readonly endedAt?: number | null;
}

function teamOf(game: GameFacts, p: PlayerId): TeamId | null {
  if (game.teams === null) return null;
  return game.teams.A.includes(p) ? 'A' : 'B';
}

export function game(spec: GameSpec): GameFacts {
  const g: GameFacts = {
    id: spec.id,
    sessionId: spec.sessionId,
    index: spec.index ?? 0,
    format: spec.format,
    playerIds: spec.playerIds,
    teams: spec.teams ?? null,
    breakerId: spec.breakerId,
    winnerIds: spec.winnerIds,
    winnerTeam: null,
    endReason: spec.endReason ?? (spec.winnerIds.length > 0 ? 'eightMade' : 'abandoned'),
    startedAt: spec.startedAt,
    endedAt: spec.endedAt === undefined ? spec.startedAt + 90_000 : spec.endedAt,
  };
  const winner = spec.winnerIds[0];
  return winner === undefined ? g : { ...g, winnerTeam: teamOf(g, winner) };
}

export interface Step {
  readonly by: PlayerId;
  readonly type?: ShotType;
  readonly before?: TableState;
  readonly after?: TableState;
  /** Tag the after-state with this best P. */
  readonly p?: number;
  readonly legal?: readonly BallId[];
  readonly legalNext?: readonly BallId[];
  readonly legalOpp?: readonly BallId[];
  readonly pocketed?: readonly BallId[];
  readonly scratch?: boolean;
  readonly fouls?: readonly FoulKind[];
  readonly continued?: boolean;
  readonly won?: boolean;
  readonly lost?: boolean;
  readonly sigma?: number;
  readonly nextSigma?: number | null;
  readonly aimErrorDeg?: number;
}

function aim(errorDeg: number): AimMeasurement {
  return {
    firstObjectBallId: 1,
    directionRad: 0,
    inferredPocketId: 'footLeft',
    aimErrorDeg: errorDeg,
    cutAngleRad: 0.3,
    cueDistance: 500,
    firstContactBallId: 1,
  };
}

/**
 * Expands a rack script. Defaults: the first shot is the break; before = previous after (the
 * full rack on a 200 mm grid for the first shot); after = before minus pocketed balls;
 * made = a legal ball pocketed without scratch or foul; continued = the next step is by the
 * same shooter; opponents = the other side; solo racks have no next shooter.
 */
export function rack(g: GameFacts, steps: readonly Step[]): ShotFacts[] {
  const shots: ShotFacts[] = [];
  let state = grid(ALL, 200);
  let turnIndex = 0;
  steps.forEach((step, i) => {
    const prev = steps[i - 1];
    const next = steps[i + 1];
    if (prev !== undefined && prev.by !== step.by) turnIndex += 1;
    const before = step.before ?? state;
    const pocketed = step.pocketed ?? [];
    const legal = step.legal ?? OPEN;
    const scratch = step.scratch ?? false;
    const fouls = step.fouls ?? [];
    const rawAfter = step.after ?? table(...before.balls.filter((b) => !pocketed.includes(b.id)));
    const after = step.p === undefined ? rawAfter : tagP(rawAfter, step.p);
    const nextShooterId = g.format === 'solo' || next === undefined ? null : next.by;
    const team = teamOf(g, step.by);
    const opponentIds =
      g.teams === null
        ? g.playerIds.filter((p) => p !== step.by)
        : team === 'A'
          ? g.teams.B
          : g.teams.A;
    shots.push({
      id: `${g.id}-${i}`,
      gameId: g.id,
      sessionId: g.sessionId,
      index: i,
      turnIndex,
      timestamp: g.startedAt + (i + 1) * 1000,
      format: g.format,
      shooterId: step.by,
      teamId: team,
      opponentIds,
      nextShooterId,
      type: step.type ?? (i === 0 ? 'break' : 'shot'),
      before,
      after,
      legalAtStart: legal,
      legalNextForShooter: step.legalNext ?? legal,
      legalNextForOpponent: step.legalOpp ?? OPEN,
      pocketed,
      scratch,
      fouls,
      made: !scratch && fouls.length === 0 && pocketed.some((id) => legal.includes(id)),
      turnContinued: step.continued ?? next?.by === step.by,
      wonRack: step.won ?? false,
      lostRack: step.lost ?? false,
      sigmaAtShotDeg: step.sigma ?? 1,
      nextShooterSigmaDeg:
        step.nextSigma === undefined ? (nextShooterId === null ? null : 1) : step.nextSigma,
      aim: step.aimErrorDeg === undefined ? null : aim(step.aimErrorDeg),
    });
    state = after;
  });
  return shots;
}
