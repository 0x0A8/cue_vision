/** Solo practice ruling: every object ball is legal, the shooter always continues (SPEC §9.2). */
import type { FoulKind } from '../../engine/records.ts';
import type { BallId } from '../../engine/types.ts';
import type { RulesConfig } from './config.ts';
import { isMade, type ShotRuling } from './eightBall.ts';

export function ruleSoloShot(input: {
  readonly isBreak: boolean;
  readonly legalAtStart: readonly BallId[];
  readonly pocketed: readonly BallId[];
  readonly fouls: readonly FoulKind[];
  readonly onTableAfter: readonly BallId[];
  readonly rules: RulesConfig;
}): ShotRuling {
  const scratch = input.fouls.includes('scratch');
  const cleared = !input.onTableAfter.some((id) => id !== 0);
  return {
    made: isMade(input.legalAtStart, input.pocketed, input.fouls),
    continues: true,
    assign: null,
    ballInHand: scratch
      ? { behindHeadString: input.isBreak && input.rules.scratchOnBreak === 'behindHeadString' }
      : null,
    respotEight: false,
    end: cleared ? { result: 'win', reason: 'soloCleared' } : null,
  };
}
