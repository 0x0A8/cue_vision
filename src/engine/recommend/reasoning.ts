import type { ShotOption, SpeedClass } from '../physics/constants.ts';
import type { PocketId } from '../table/pockets.ts';
import type { BallId } from '../types.ts';
import type { TipLabel } from './types.ts';

/**
 * Plain-English pocket names. Orientation convention (the table frame): the head end is where
 * the break is played from (−x); "left" and "right" are as seen by a player standing at the
 * head end looking towards the foot (+y is left).
 */
const POCKET_NAMES: Readonly<Record<PocketId, string>> = {
  headLeft: 'head left corner',
  headRight: 'head right corner',
  sideLeft: 'left side',
  sideRight: 'right side',
  footLeft: 'foot left corner',
  footRight: 'foot right corner',
};

export function pocketName(id: PocketId): string {
  return POCKET_NAMES[id];
}

/** Cut buckets (SPEC §7.4): straight-in < 5°, slight < 15°, half-ball 15-45°, thin > 45°. */
export function cutBucket(cutDeg: number): string {
  if (cutDeg < 5) return 'straight-in';
  if (cutDeg < 15) return 'slight cut';
  if (cutDeg <= 45) return 'half-ball cut';
  return 'thin cut';
}

export type RailName = 'head' | 'foot' | 'left' | 'right';

export type LeaveSummary =
  | { readonly kind: 'wins' }
  | { readonly kind: 'none' }
  | { readonly kind: 'scratch' }
  | { readonly kind: 'kiss'; readonly ballId: BallId }
  | { readonly kind: 'shot'; readonly ballId: BallId; readonly cutDeg: number; readonly p: number }
  | { readonly kind: 'nothing' };

export interface ReasonInput {
  readonly cutDeg: number;
  readonly pocketId: PocketId;
  /** Object ball distance to the pocket, mm. */
  readonly objectDistance: number;
  readonly frozenRail: RailName | null;
  readonly speed: SpeedClass;
  readonly option: ShotOption;
  readonly tip: TipLabel;
  readonly leave: LeaveSummary;
  readonly scratchRisk: number;
}

const TIP_TEXT: Readonly<Record<TipLabel, string>> = {
  center: 'centre ball',
  top: 'above centre',
  bottom: 'below centre',
};

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (p: number): string => `${String(Math.round(p * 100))}%`;

function leaveText(leave: LeaveSummary): string {
  switch (leave.kind) {
    case 'wins':
      return 'Wins the game.';
    case 'none':
      return '';
    case 'scratch':
      return 'Cue ball heads for a pocket: scratch.';
    case 'kiss':
      return `Cue ball may run into the ${String(leave.ballId)}; leave uncertain.`;
    case 'nothing':
      return 'Leaves no clear next shot.';
    case 'shot':
      return `Leaves ${leave.cutDeg < 5 ? 'straight-in' : `a ${cutBucket(leave.cutDeg)}`} on the ${String(leave.ballId)} (${pct(leave.p)}).`;
  }
}

/** Templated reasoning, e.g. "Thin cut, 47° into the foot left corner, 0.9 m. Soft draw, ..." */
export function reasoningText(r: ReasonInput): string {
  const cut = Math.round(r.cutDeg);
  const parts = [
    `${capitalise(cutBucket(r.cutDeg))}, ${String(cut)}° into the ${pocketName(r.pocketId)}, ${(r.objectDistance / 1000).toFixed(1)} m.`,
  ];
  if (r.frozenRail !== null) parts.push(`Object ball frozen to the ${r.frozenRail} rail.`);
  parts.push(`${capitalise(r.speed)} ${r.option}, ${TIP_TEXT[r.tip]}.`);
  const leave = leaveText(r.leave);
  if (leave !== '') parts.push(leave);
  if (r.scratchRisk > 0 && r.leave.kind !== 'scratch')
    parts.push(`Scratch risk ${pct(r.scratchRisk)}.`);
  return parts.join(' ');
}
