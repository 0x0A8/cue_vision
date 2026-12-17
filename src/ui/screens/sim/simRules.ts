import { ballKind, type BallId, type TableState } from '../../../engine/index.ts';

/**
 * Sim Mode's lightweight "what may I hit" model. It is a sandbox, not a full game: no turns or
 * fouls, just the legal targets and what pocketing one leads to, for the recommender's leave term.
 */
export type SimMode = 'open' | 'solids' | 'stripes' | 'nine' | 'any';

export const SIM_MODES: readonly { value: SimMode; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'solids', label: 'Solids' },
  { value: 'stripes', label: 'Stripes' },
  { value: 'nine', label: '9-ball' },
  { value: 'any', label: 'Any' },
];

export interface NextLegal {
  readonly legal: readonly BallId[];
  readonly winsGame: boolean;
}

function objectIds(state: TableState): BallId[] {
  return state.balls
    .map((b) => b.id)
    .filter((id) => id !== 0)
    .sort((a, b) => a - b);
}

function groupOf(mode: 'solids' | 'stripes', ids: readonly BallId[]): BallId[] {
  const g = mode === 'solids' ? 'solid' : 'stripe';
  return ids.filter((id) => ballKind(id) === g);
}

function legalAmong(mode: SimMode, ids: readonly BallId[]): BallId[] {
  switch (mode) {
    case 'open':
      return ids.filter((id) => id !== 8);
    case 'solids':
    case 'stripes': {
      const g = groupOf(mode, ids);
      return g.length > 0 ? g : ids.filter((id) => id === 8);
    }
    case 'nine':
      return ids.length > 0 ? [Math.min(...ids) as BallId] : [];
    case 'any':
      return [...ids];
  }
}

export function legalTargets(mode: SimMode, state: TableState): BallId[] {
  return legalAmong(mode, objectIds(state));
}

/** What the shooter may hit after pocketing `pocketed`, and whether that pot wins. */
export function nextLegalFn(mode: SimMode, state: TableState): (pocketed: BallId) => NextLegal {
  const ids = objectIds(state);
  return (pocketed) => {
    const rest = ids.filter((id) => id !== pocketed);
    if (mode === 'nine') {
      if (pocketed === 9) return { legal: [], winsGame: true };
      return { legal: legalAmong('nine', rest), winsGame: false };
    }
    if (mode === 'any') return { legal: rest, winsGame: rest.length === 0 };
    if (pocketed === 8) {
      const wins = mode !== 'open' && groupOf(mode, ids).length === 0;
      return { legal: [], winsGame: wins };
    }
    const group = mode === 'open' ? groupAfterPot(pocketed) : mode;
    return { legal: legalAmong(group, rest), winsGame: false };
  };
}

function groupAfterPot(id: BallId): 'solids' | 'stripes' {
  return ballKind(id) === 'stripe' ? 'stripes' : 'solids';
}

/** After a pot in Sim Mode, an open table takes the group of the first ball pocketed. */
export function modeAfterPots(mode: SimMode, pocketed: readonly BallId[]): SimMode {
  if (mode !== 'open') return mode;
  const first = pocketed.find((id) => id !== 0 && id !== 8);
  return first === undefined ? mode : groupAfterPot(first);
}
