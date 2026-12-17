/**
 * 8-ball rule variants (docs/SPEC.md §9.3). Defaults follow the WPA World Standardized Rules,
 * adapted for no called shots. Rules that are not configurable (fixed WPA behaviour):
 * - the 8 is legal only when the shooter's group was cleared before the shot, so pocketing it on
 *   the same shot as the last group ball loses;
 * - the 8 pocketed together with a scratch or any other foul loses;
 * - the 8 leaving the table is indistinguishable from pocketing it, so it is treated as pocketed
 *   (a correction can mark it as off the table, which loses).
 */
export type EightOnBreakChoice = 'reRack' | 'respot';

export interface RulesConfig {
  /** false (WPA): the table is open after the break whatever was pocketed. */
  readonly breakAssigns: boolean;
  /** Both groups pocketed on one open-table shot: 'stayOpen' (WPA) or 'majority' (more balls wins, ties stay open). */
  readonly openTableBothGroups: 'stayOpen' | 'majority';
  /** 8 pocketed on a legal break: the breaker re-racks and breaks again, or spots the 8 and continues. */
  readonly eightOnBreak: EightOnBreakChoice;
  /**
   * 8 pocketed on the break with a scratch (or another foul): the incoming player chooses between a
   * re-rack (and breaks it) or spotting the 8 and taking ball in hand behind the head string.
   */
  readonly eightOnBreakWithFoul: EightOnBreakChoice;
  /** Ball in hand after a scratch on the break: behind the head string (WPA) or anywhere. */
  readonly scratchOnBreak: 'behindHeadString' | 'anywhere';
}

export const WPA_RULES: RulesConfig = {
  breakAssigns: false,
  openTableBothGroups: 'stayOpen',
  eightOnBreak: 'reRack',
  eightOnBreakWithFoul: 'reRack',
  scratchOnBreak: 'behindHeadString',
};

/** WPA defaults with selected overrides. */
export function resolveRules(overrides: Partial<RulesConfig> = {}): RulesConfig {
  return { ...WPA_RULES, ...overrides };
}
