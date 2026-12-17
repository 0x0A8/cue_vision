import { ballKind, type GameFormat, type PlayerId } from '../../../engine/index.ts';
import type { RackState } from '../../../game/index.ts';
import type { SimMode } from '../sim/simRules.ts';

/** The shooter's target rules as a Sim mode, so Live and Sim share the recommender wiring. */
export function modeForShooter(
  format: GameFormat,
  rack: RackState,
  shooterId: PlayerId | null,
): SimMode {
  if (format === 'solo') return 'any';
  if (rack.openTable || shooterId === null) return 'open';
  const g = rack.groupByPlayer[shooterId];
  if (g !== undefined) return g;
  // Fallback: infer the group from the legal set (8 only means the group is cleared).
  const first = rack.legal.find((id) => id !== 8);
  return first !== undefined && ballKind(first) === 'stripe' ? 'stripes' : 'solids';
}

/** One-line rack status for the side panel. */
export function rackStatus(format: GameFormat, rack: RackState, onTable: number): string {
  if (rack.finished) return 'Rack over';
  if (rack.breakPending) return 'Break';
  if (format === 'solo') return `${String(onTable)} balls left`;
  if (rack.openTable) return 'Open table';
  if (rack.legal.length === 1 && rack.legal[0] === 8) return 'On the 8';
  const kind = rack.legal.some((id) => ballKind(id) === 'stripe') ? 'Stripes' : 'Solids';
  return `${kind} · ${String(rack.legal.length)} left`;
}
