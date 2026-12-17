import { ballColorGroup, ballKind, type BallColorGroup, type BallId } from '../../engine/index.ts';

/** CSS custom property for each colour group (values live in tokens.css). */
const GROUP_VAR: Readonly<Record<BallColorGroup, string>> = {
  white: 'var(--ball-white)',
  yellow: 'var(--ball-yellow)',
  blue: 'var(--ball-blue)',
  red: 'var(--ball-red)',
  purple: 'var(--ball-purple)',
  orange: 'var(--ball-orange)',
  green: 'var(--ball-green)',
  maroon: 'var(--ball-maroon)',
  black: 'var(--ball-black)',
};

export interface BallStyle {
  readonly base: string;
  readonly band: string | null;
  readonly showNumber: boolean;
}

export function ballStyle(id: BallId): BallStyle {
  const color = GROUP_VAR[ballColorGroup(id)];
  const kind = ballKind(id);
  if (kind === 'cue') return { base: color, band: null, showNumber: false };
  if (kind === 'stripe') return { base: 'var(--ball-white)', band: color, showNumber: true };
  return { base: color, band: null, showNumber: true };
}

/**
 * SVG path for the stripe band: the part of a circle of radius r (centred at 0,0) between
 * y = -h and y = h.
 */
export function stripeBandPath(r: number, h: number): string {
  const w = Math.sqrt(r * r - h * h);
  const f = (n: number): string => n.toFixed(3);
  return [
    `M ${f(-w)} ${f(-h)}`,
    `L ${f(w)} ${f(-h)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(h)}`,
    `L ${f(-w)} ${f(h)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(-w)} ${f(-h)}`,
    'Z',
  ].join(' ');
}
