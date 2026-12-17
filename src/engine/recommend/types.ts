import type { MakeModel, MakeOptions } from '../make/probability.ts';
import type { ShotOption, SpeedClass } from '../physics/constants.ts';
import type { PhysicsModel } from '../physics/model.ts';
import type { StrikePlan } from '../physics/motion1d.ts';
import type { PocketId } from '../table/pockets.ts';
import type { TableSpec } from '../table/spec.ts';
import type { BallId, TableState, Vec2 } from '../types.ts';

/** What becomes legal once `pocketed` drops (a rules concern, so the caller supplies it). */
export interface NextLegal {
  readonly legal: readonly BallId[];
  /** Pocketing this ball wins the game: its leave counts as bestNextP = 1. */
  readonly winsGame: boolean;
}

export interface RecommendContext {
  readonly table: TableSpec;
  /** Balls the shooter may legally pot now. Only these are ever recommended. */
  readonly legal: readonly BallId[];
  readonly nextLegal: (pocketed: BallId) => NextLegal;
  /** Shooter aim error σ, degrees. */
  readonly sigmaAimDeg: number;
  /** Position weight γ (default 0.6). */
  readonly gamma?: number;
  /** Scratch penalty λ (default 1). */
  readonly lambda?: number;
  /** Contact speed per class, m/s (defaults 1.2 / 2.2 / 3.6). */
  readonly speedsMps?: Partial<Readonly<Record<SpeedClass, number>>>;
  /** Lite make-model options (ignored for P when `model.make` is supplied). */
  readonly make?: MakeOptions;
  readonly model?: { readonly physics: PhysicsModel; readonly make: MakeModel };
  /** Ball in hand restricted to behind the head string (x ≤ −L/4). */
  readonly behindHeadString?: boolean;
  /** Number of (ball, pocket) recommendations to return (default 3). */
  readonly maxResults?: number;
}

export type TipLabel = 'center' | 'top' | 'bottom';

export interface TipInfo {
  /** Vertical tip offset b, fraction of R (+ above centre). */
  readonly offset: number;
  readonly label: TipLabel;
}

export interface Line {
  readonly from: Vec2;
  readonly to: Vec2;
}

export interface Recommendation {
  readonly targetBall: BallId;
  readonly pocket: PocketId;
  readonly ghost: Vec2;
  /** Cue ball centre → ghost. */
  readonly aimLine: Line;
  /** Object ball centre → pocket aim point. */
  readonly objectLine: Line;
  /** Cue ball path after contact (nominal speed), starting at the ghost. */
  readonly cuePath: readonly Vec2[];
  /** Nominal cue ball rest position; null on a nominal scratch. */
  readonly cueRest: Vec2 | null;
  readonly tip: TipInfo;
  readonly speed: { readonly class: SpeedClass; readonly mps: number };
  readonly option: ShotOption;
  readonly pMake: number;
  /** Fraction of the speed samples (×0.85, ×1, ×1.15) that scratch. */
  readonly scratchRisk: number;
  /** Mean best next-shot P over the non-scratch samples (kisses weighted ×0.5). */
  readonly leaveBestP: number;
  readonly score: number;
  readonly cutAngleDeg: number;
  /** Ball the cue ball runs into on the nominal path, if any (leave uncertain). */
  readonly kissedBallId: BallId | null;
  readonly reasoning: string;
  /** Strike parameters, for executing the shot in Sim Mode. */
  readonly strike: StrikePlan;
}

export interface Recommender {
  recommend(state: TableState, ctx: RecommendContext): Recommendation[];
}
