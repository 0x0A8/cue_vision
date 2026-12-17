/**
 * Canonical shot / game facts shared by the game layer (producer) and engine/stats (consumer).
 * They are plain data, so stats need no knowledge of the rules: everything rule-dependent
 * (legal balls, next shooter, win/loss) is resolved by src/game and recorded here.
 * See docs/SPEC.md §9-§11.
 */
import type { PocketId } from './table/pockets.ts';
import type { BallId, TableState } from './types.ts';

export type PlayerId = string;
export type TeamId = 'A' | 'B';
export type Group = 'solids' | 'stripes';
export type GameFormat = 'solo' | 'singles' | 'doubles' | 'rotation';
export type ShotType = 'break' | 'shot';
export type FoulKind = 'scratch' | 'wrongBallFirst' | 'noRail' | 'other';
export type GameEndReason =
  | 'eightMade'
  | 'scratchOnEight'
  | 'foulOnEight'
  | 'earlyEight'
  | 'eightOffTable'
  | 'forfeit'
  | 'soloCleared'
  | 'abandoned'
  | 'reRack';

/** Phase 6 motion-tracking measurements for one shot. */
export interface AimMeasurement {
  readonly firstObjectBallId: BallId;
  /** Initial travel direction of the first object ball, radians in table coordinates. */
  readonly directionRad: number;
  readonly inferredPocketId: PocketId;
  /** Signed: + overcut, - undercut (degrees). */
  readonly aimErrorDeg: number;
  readonly cutAngleRad: number;
  /** Cue ball travel to contact, mm. */
  readonly cueDistance: number;
  readonly firstContactBallId: BallId | null;
}

export interface ShotFacts {
  readonly id: string;
  readonly gameId: string;
  readonly sessionId: string;
  /** 0-based index within the rack. */
  readonly index: number;
  /** 0-based inning (turn) number within the rack. */
  readonly turnIndex: number;
  readonly timestamp: number;
  readonly format: GameFormat;
  readonly shooterId: PlayerId;
  readonly teamId: TeamId | null;
  readonly opponentIds: readonly PlayerId[];
  /** Who shoots next in this rack (null when the rack ended on this shot, or solo). */
  readonly nextShooterId: PlayerId | null;
  readonly type: ShotType;
  readonly before: TableState;
  readonly after: TableState;
  /** Balls that counted for the shooter when this shot started. */
  readonly legalAtStart: readonly BallId[];
  /** The shooter's legal balls after this shot (shape quality uses these). */
  readonly legalNextForShooter: readonly BallId[];
  /** The next shooter's legal balls after this shot (sell-out uses these). */
  readonly legalNextForOpponent: readonly BallId[];
  readonly pocketed: readonly BallId[];
  readonly scratch: boolean;
  readonly fouls: readonly FoulKind[];
  /** At least one legal ball pocketed, no scratch, no foul. */
  readonly made: boolean;
  readonly turnContinued: boolean;
  /** The rack ended on this shot with the shooter (or their team) winning. */
  readonly wonRack: boolean;
  /** The rack ended on this shot with the shooter (or their team) losing. */
  readonly lostRack: boolean;
  readonly sigmaAtShotDeg: number;
  readonly nextShooterSigmaDeg: number | null;
  readonly aim: AimMeasurement | null;
}

export interface GameFacts {
  readonly id: string;
  readonly sessionId: string;
  readonly index: number;
  readonly format: GameFormat;
  readonly playerIds: readonly PlayerId[];
  readonly teams: { readonly A: readonly PlayerId[]; readonly B: readonly PlayerId[] } | null;
  readonly breakerId: PlayerId;
  /** Winning player(s): one for singles/rotation, two for doubles, empty if none. */
  readonly winnerIds: readonly PlayerId[];
  readonly winnerTeam: TeamId | null;
  readonly endReason: GameEndReason | null;
  readonly startedAt: number;
  readonly endedAt: number | null;
}
