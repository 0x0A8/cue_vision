import { DEFAULT_CONTACT_SPEEDS_MPS, type SpeedClass } from '../physics/constants.ts';
import { tableLandmarks } from '../table/landmarks.ts';
import type { TableSpec } from '../table/spec.ts';
import type { Vec2 } from '../types.ts';
import type { TipInfo } from './types.ts';

/** Fixed break card (SPEC §7.4): no aim line, just the setup. */
export interface BreakCard {
  readonly kind: 'break';
  /** Suggested cue ball spot: on the head string, centred. */
  readonly cueBall: Vec2;
  readonly speed: { readonly class: 'firm'; readonly mps: number };
  readonly tip: TipInfo;
  readonly text: string;
}

export function recommendBreak(
  table: TableSpec,
  speedsMps: Partial<Readonly<Record<SpeedClass, number>>> = {},
): BreakCard {
  return {
    kind: 'break',
    cueBall: tableLandmarks(table).headSpot,
    speed: { class: 'firm', mps: speedsMps.firm ?? DEFAULT_CONTACT_SPEEDS_MPS.firm },
    tip: { offset: 0, label: 'center' },
    text: 'Break: cue ball on the head string, firm, centre-ball.',
  };
}
