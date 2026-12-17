import {
  bestShotProbability,
  recommend,
  type PlayerId,
  type Recommendation,
  type ShotFacts,
  type TableSpec,
} from '../../../engine/index.ts';
import type { Session, ShotObservation } from '../../../game/index.ts';
import { nextLegalFn } from '../sim/simRules.ts';

export interface ReviewStep {
  readonly rackId: string;
  readonly rackIndex: number;
  readonly obs: ShotObservation;
  readonly shot: ShotFacts | undefined;
}

/** Every observation of the session in order, paired with its derived shot (if it counted). */
export function reviewSteps(session: Session): ReviewStep[] {
  return session.racks.flatMap((rack, rackIndex) =>
    rack.observations.map((obs) => ({
      rackId: rack.setup.rackId,
      rackIndex,
      obs,
      shot: rack.result.shots.find((s) => s.id === obs.id),
    })),
  );
}

export interface StepMetrics {
  /** Best make probability the shooter had before the shot (σ at the time). */
  readonly bestBefore: number | null;
  /** The recommender's pick before the shot, for "recommendation vs outcome". */
  readonly recommended: Recommendation | null;
  /** Shape: best make probability on the shooter's next legal balls, when they continued. */
  readonly shape: number | null;
  /** Whether the shot pocketed the recommended ball. */
  readonly followedRec: boolean | null;
}

export function stepMetrics(table: TableSpec, step: ReviewStep): StepMetrics {
  const shot = step.shot;
  if (shot === undefined || shot.type === 'break') {
    return { bestBefore: null, recommended: null, shape: null, followedRec: null };
  }
  const sigma = shot.sigmaAtShotDeg;
  const before = step.obs.before;
  const hasCue = before.balls.some((b) => b.id === 0);
  const best = hasCue ? bestShotProbability(table, before, shot.legalAtStart, sigma).p : null;
  const recs = hasCue
    ? recommend(before, {
        table,
        legal: shot.legalAtStart,
        nextLegal: nextLegalFn('any', before),
        sigmaAimDeg: sigma,
        maxResults: 1,
      })
    : [];
  const rec = recs[0] ?? null;
  const shape =
    shot.turnContinued &&
    shot.legalNextForShooter.length > 0 &&
    step.obs.after.balls.some((b) => b.id === 0)
      ? bestShotProbability(table, step.obs.after, shot.legalNextForShooter, sigma).p
      : null;
  return {
    bestBefore: best,
    recommended: rec,
    shape,
    followedRec: rec === null ? null : shot.pocketed.includes(rec.targetBall),
  };
}

export function shooterOf(step: ReviewStep): PlayerId | null {
  return step.shot?.shooterId ?? null;
}
