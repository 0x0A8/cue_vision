/** Ruling for one 8-ball shot (SPEC §9.3, WPA adapted for no called shots). */
import type { FoulKind, GameEndReason, Group } from '../../engine/records.ts';
import type { BallId } from '../../engine/types.ts';
import type { BallInHand } from '../types.ts';
import type { EightOnBreakChoice, RulesConfig } from './config.ts';
import { groupFromPocketed } from './legal.ts';

export interface ShotRulingInput {
  readonly isBreak: boolean;
  readonly legalAtStart: readonly BallId[];
  /** Object balls pocketed (8 included). */
  readonly pocketed: readonly BallId[];
  /** All fouls, scratch included. */
  readonly fouls: readonly FoulKind[];
  readonly openTable: boolean;
  readonly eightOffTable: boolean;
  readonly rules: RulesConfig;
  /** Choice for an 8 on the break, already resolved against the rules and the foul. */
  readonly eightOnBreakChoice: EightOnBreakChoice;
}

export type RackEnd =
  | { readonly result: 'win' | 'loss'; readonly reason: GameEndReason }
  | { readonly result: 'reRack'; readonly incomingBreaks: boolean };

export interface ShotRuling {
  readonly made: boolean;
  readonly continues: boolean;
  /** Group earned by the shooter's side on this shot. */
  readonly assign: Group | null;
  /** Ball in hand for the next shooter. */
  readonly ballInHand: BallInHand | null;
  /** The 8 is spotted back on the table. */
  readonly respotEight: boolean;
  readonly end: RackEnd | null;
}

export function isMade(
  legalAtStart: readonly BallId[],
  pocketed: readonly BallId[],
  fouls: readonly FoulKind[],
): boolean {
  return fouls.length === 0 && pocketed.some((id) => legalAtStart.includes(id));
}

function rulingForBreak(input: ShotRulingInput, made: boolean): ShotRuling {
  const { pocketed, fouls, rules } = input;
  const foul = fouls.length > 0;
  const scratch = fouls.includes('scratch');
  const assign =
    rules.breakAssigns && !foul && input.openTable
      ? groupFromPocketed(
          pocketed.filter((id) => id !== 8),
          rules.openTableBothGroups,
        )
      : null;
  if (pocketed.includes(8)) {
    if (input.eightOnBreakChoice === 'reRack') {
      return {
        made,
        continues: false,
        assign: null,
        ballInHand: null,
        respotEight: false,
        end: { result: 'reRack', incomingBreaks: foul },
      };
    }
    // Respot: with a foul the incoming player takes ball in hand behind the head string (WPA 3.3/3.4).
    return {
      made,
      continues: !foul,
      assign,
      ballInHand: foul ? { behindHeadString: true } : null,
      respotEight: true,
      end: null,
    };
  }
  return {
    made,
    continues: !foul && pocketed.length > 0,
    assign,
    ballInHand: foul
      ? { behindHeadString: scratch && rules.scratchOnBreak === 'behindHeadString' }
      : null,
    respotEight: false,
    end: null,
  };
}

export function ruleEightBallShot(input: ShotRulingInput): ShotRuling {
  const { legalAtStart, pocketed, fouls } = input;
  const made = isMade(legalAtStart, pocketed, fouls);
  if (input.isBreak) return rulingForBreak(input, made);
  const foul = fouls.length > 0;
  if (pocketed.includes(8)) {
    const eightLegal = legalAtStart.length === 1 && legalAtStart[0] === 8;
    let end: RackEnd;
    if (input.eightOffTable) end = { result: 'loss', reason: 'eightOffTable' };
    else if (!eightLegal) end = { result: 'loss', reason: 'earlyEight' };
    else if (foul)
      end = {
        result: 'loss',
        reason: fouls.includes('scratch') ? 'scratchOnEight' : 'foulOnEight',
      };
    else end = { result: 'win', reason: 'eightMade' };
    return { made, continues: false, assign: null, ballInHand: null, respotEight: false, end };
  }
  return {
    made,
    continues: made,
    assign:
      input.openTable && !foul
        ? groupFromPocketed(pocketed, input.rules.openTableBothGroups)
        : null,
    ballInHand: foul ? { behindHeadString: false } : null,
    respotEight: false,
    end: null,
  };
}
