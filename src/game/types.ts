/**
 * Game-layer types: session setup, rack setup, shot observations, corrections and the derived
 * rack state (docs/SPEC.md §8-§10). All data is plain, readonly and JSON-serialisable.
 */
import type {
  AimMeasurement,
  FoulKind,
  GameEndReason,
  GameFacts,
  GameFormat,
  Group,
  PlayerId,
  ShotFacts,
  TeamId,
} from '../engine/records.ts';
import type { BallId, TableState } from '../engine/types.ts';
import type { EightOnBreakChoice, RulesConfig } from './rules/config.ts';

export type { EightOnBreakChoice, RulesConfig } from './rules/config.ts';

/** Default aiming precision for a player without a profile value (SPEC §8.1). */
export const DEFAULT_SIGMA_AIM_DEG = 1.0;

export interface PlayerRef {
  readonly id: PlayerId;
  readonly sigmaAimDeg: number;
}

export interface Teams {
  readonly A: readonly PlayerId[];
  readonly B: readonly PlayerId[];
}

export type RotationRule = 'winnerStays' | 'roundRobin';
export type BreakRule = 'winner' | 'loser' | 'alternate';
/**
 * Doubles inning order across racks (SPEC §8.2):
 * - 'continue': each team's members keep alternating from where the previous rack stopped;
 * - 'restart': each rack, a team opens with the member who did not open for it last rack.
 */
export type DoublesOrder = 'continue' | 'restart';

export interface SessionSetup {
  readonly id: string;
  readonly format: GameFormat;
  /** Roster order. Rotation queues and round-robin schedules follow it. */
  readonly players: readonly PlayerRef[];
  /** Doubles only: A = (a1, a2), B = (b1, b2). */
  readonly teams: Teams | null;
  readonly rotationRule: RotationRule;
  /** Resolved by the caller ("Random" is drawn in the UI). */
  readonly firstBreakerId: PlayerId;
  readonly breakRule: BreakRule;
  readonly doublesOrder: DoublesOrder;
  readonly rules: RulesConfig;
  readonly createdAt: number;
}

export interface RackSetup {
  readonly rackId: string;
  readonly sessionId: string;
  /** 0-based index within the session (re-racks count as racks). */
  readonly index: number;
  /** The 1 (solo), 2 (singles / rotation) or 4 (doubles) players at the table. */
  readonly playerIds: readonly PlayerId[];
  readonly teams: Teams | null;
  readonly breakerId: PlayerId;
  /** Shooter cycle used on every turn change; starts with the breaker. */
  readonly inningOrder: readonly PlayerId[];
  readonly startedAt: number;
  /** The choice made on the Next rack card after an 8 on the break; null = RulesConfig default. */
  readonly eightOnBreakChoice: EightOnBreakChoice | null;
}

/** Fouls the user can declare (scratch is always derived from the snapshots). */
export type UserFoulKind = Exclude<FoulKind, 'scratch'>;

/**
 * Corrections interpreted by the game layer (SPEC §9.4). Ball ID changes and phantom/missed balls
 * are applied upstream to the TableState snapshots. At most one correction per key is kept
 * (key = type, plus ballId for markPocketed); the latest wins.
 */
export type Correction =
  /** The ball was pocketed although vision still sees it (true), or is still on the table (false). */
  | { readonly type: 'markPocketed'; readonly ballId: BallId; readonly pocketed: boolean }
  /** Pins the shooter of this shot; null removes the pin. */
  | { readonly type: 'setShooter'; readonly playerId: PlayerId | null }
  /** Replaces the detected non-scratch fouls of this shot (empty = no foul). */
  | { readonly type: 'foul'; readonly fouls: readonly UserFoulKind[] }
  /** The observation is not a shot (e.g. the table was bumped). */
  | { readonly type: 'notAShot'; readonly value: boolean }
  /** The 8 left the table (loses; on the break it counts as an 8 on the break with a foul). */
  | { readonly type: 'eightOffTable'; readonly value: boolean };

export interface ShotObservation {
  readonly id: string;
  readonly timestamp: number;
  readonly before: TableState;
  readonly after: TableState;
  /** Phase 6: first ball the cue ball touched. Absent = unknown, null = no contact. */
  readonly firstContactBallId?: BallId | null;
  /** Phase 6: object-ball direction / aim error from motion tracking (absent = not measured). */
  readonly aim?: AimMeasurement | null;
  readonly corrections: readonly Correction[];
}

export interface BallInHand {
  readonly behindHeadString: boolean;
}

/** 'reRack' voids the rack after an 8 on the break; the next rack is a re-rack. */
export type RackEndReason = GameEndReason | 'reRack';

export interface ManualEnd {
  readonly reason: 'forfeit' | 'abandoned';
  readonly winnerId: PlayerId | null;
  readonly at: number;
}

export interface RackState {
  readonly rackId: string;
  /** Counted shots so far (not-a-shot and ignored observations excluded). */
  readonly shotCount: number;
  /** Inning index of the next shot. */
  readonly turnIndex: number;
  /** True until the break shot has been observed. */
  readonly breakPending: boolean;
  /** No groups assigned yet (always false in solo). */
  readonly openTable: boolean;
  /** Group per player (both members of a doubles team share it). */
  readonly groupByPlayer: Readonly<Record<PlayerId, Group>>;
  /** Who shoots next; null when the rack is finished. */
  readonly shooterId: PlayerId | null;
  /** Legal balls for the current shooter. */
  readonly legal: readonly BallId[];
  readonly ballInHand: BallInHand | null;
  readonly finished: boolean;
  readonly winnerIds: readonly PlayerId[];
  readonly winnerTeam: TeamId | null;
  readonly endReason: RackEndReason | null;
  /** After an 8 on the break with re-rack: who breaks the re-rack. */
  readonly reRackBreakerId: PlayerId | null;
  readonly endedAt: number | null;
  /** Observations recorded after the rack had ended (not counted). */
  readonly ignoredObservationIds: readonly string[];
}

export type DerivedShot = ShotFacts;

export interface ReplayContext {
  /** sigmaAimDeg per player id. */
  readonly players: Readonly<Record<PlayerId, number>>;
  readonly format: GameFormat;
  readonly rules: RulesConfig;
  readonly manualEnd?: ManualEnd | null;
}

export interface ReplayResult {
  readonly shots: readonly ShotFacts[];
  readonly state: RackState;
  readonly game: GameFacts;
}
