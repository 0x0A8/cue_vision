/** Reading and editing the corrections stored on a shot observation (SPEC §9.4). */
import type { PlayerId } from '../../engine/records.ts';
import type { BallId } from '../../engine/types.ts';
import type { Correction, UserFoulKind } from '../types.ts';

/** The effective corrections of one observation (latest correction per key wins). */
export interface ResolvedCorrections {
  readonly notAShot: boolean;
  readonly shooterId: PlayerId | null;
  /** null = no foul correction (use detected fouls). */
  readonly fouls: readonly UserFoulKind[] | null;
  readonly markedPocketed: ReadonlyMap<BallId, boolean>;
  readonly eightOffTable: boolean;
}

const FOUL_ORDER: readonly UserFoulKind[] = ['wrongBallFirst', 'noRail', 'other'];

/** Canonical order, no duplicates. */
export function normalizeFouls(fouls: readonly UserFoulKind[]): readonly UserFoulKind[] {
  return FOUL_ORDER.filter((f) => fouls.includes(f));
}

export function resolveCorrections(corrections: readonly Correction[]): ResolvedCorrections {
  let notAShot = false;
  let shooterId: PlayerId | null = null;
  let fouls: readonly UserFoulKind[] | null = null;
  let eightOffTable = false;
  const markedPocketed = new Map<BallId, boolean>();
  for (const c of corrections) {
    switch (c.type) {
      case 'notAShot':
        notAShot = c.value;
        break;
      case 'setShooter':
        shooterId = c.playerId;
        break;
      case 'foul':
        fouls = normalizeFouls(c.fouls);
        break;
      case 'eightOffTable':
        eightOffTable = c.value;
        break;
      case 'markPocketed':
        markedPocketed.set(c.ballId, c.pocketed);
        break;
    }
  }
  return { notAShot, shooterId, fouls, markedPocketed, eightOffTable };
}

function sameKey(a: Correction, b: Correction): boolean {
  if (a.type !== b.type) return false;
  if (a.type === 'markPocketed' && b.type === 'markPocketed') return a.ballId === b.ballId;
  return true;
}

/** Replaces the correction with the same key (or appends it). */
export function upsertCorrection(
  corrections: readonly Correction[],
  correction: Correction,
): readonly Correction[] {
  return [...corrections.filter((c) => !sameKey(c, correction)), correction];
}
