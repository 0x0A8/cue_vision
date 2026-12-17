/** Concise TableState / ShotObservation builders for game-layer tests. */
import type { AimMeasurement } from '../../engine/records.ts';
import type { BallId, TableState } from '../../engine/types.ts';
import type { RulesConfig } from '../rules/config.ts';
import { WPA_RULES } from '../rules/config.ts';
import type { Correction, RackSetup, ReplayContext, ShotObservation } from '../types.ts';

export const FULL_RACK: readonly BallId[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** A table with the given balls on a deterministic grid (positions are irrelevant to the rules). */
export function table(ids: readonly BallId[]): TableState {
  return {
    balls: ids.map((id) => ({
      id,
      x: -900 + (id % 8) * 250,
      y: id < 8 ? -200 : 200,
      confidence: 1,
    })),
  };
}

export function without(ids: readonly BallId[], remove: readonly BallId[]): readonly BallId[] {
  return ids.filter((id) => !remove.includes(id));
}

export interface Step {
  readonly id?: string;
  /** Balls that disappear (0 = scratch). */
  readonly pot?: readonly BallId[];
  /** Balls that reappear in the next "before" (e.g. a respotted 8 or a phantom). */
  readonly reappear?: readonly BallId[];
  readonly corrections?: readonly Correction[];
  readonly firstContact?: BallId | null;
  readonly aim?: AimMeasurement | null;
}

/**
 * Chains steps from a starting table: each after = before minus pot; the next before puts the cue
 * ball back (ball in hand) plus any `reappear` balls.
 */
export function play(
  steps: readonly Step[],
  start: readonly BallId[] = FULL_RACK,
  prefix = 'o',
  t0 = 1000,
): readonly ShotObservation[] {
  let current = [...start];
  return steps.map((step, i) => {
    const pot = step.pot ?? [];
    const after = without(current, pot);
    const obs: ShotObservation = {
      id: step.id ?? `${prefix}${i}`,
      timestamp: t0 + i * 10,
      before: table(current),
      after: table(after),
      corrections: step.corrections ?? [],
      ...(step.firstContact !== undefined ? { firstContactBallId: step.firstContact } : {}),
      ...(step.aim !== undefined ? { aim: step.aim } : {}),
    };
    const back = [...(after.includes(0) ? [] : [0 as BallId]), ...(step.reappear ?? [])];
    current = [...after, ...back].sort((a, b) => a - b);
    return obs;
  });
}

export function rackSetup(
  partial: Partial<RackSetup> & Pick<RackSetup, 'playerIds' | 'breakerId'>,
): RackSetup {
  return {
    rackId: 'r0',
    sessionId: 's1',
    index: 0,
    teams: null,
    inningOrder: [partial.breakerId, ...partial.playerIds.filter((p) => p !== partial.breakerId)],
    startedAt: 500,
    eightOnBreakChoice: null,
    ...partial,
  };
}

export function ctx(
  format: ReplayContext['format'],
  rules: Partial<RulesConfig> = {},
  players: Readonly<Record<string, number>> = { A: 1.0, B: 1.5, C: 2.0, D: 0.8 },
): ReplayContext {
  return { format, rules: { ...WPA_RULES, ...rules }, players };
}

/** Ball groups for readability. */
export const SOLIDS: readonly BallId[] = [1, 2, 3, 4, 5, 6, 7];
export const STRIPES: readonly BallId[] = [9, 10, 11, 12, 13, 14, 15];
