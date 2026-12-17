import { add, scale, sub, normalize } from '../geometry/vec2.ts';
import type { Vec2 } from '../types.ts';
import type { TableSpec } from './spec.ts';

export type PocketId =
  'headLeft' | 'headRight' | 'sideLeft' | 'sideRight' | 'footLeft' | 'footRight';

export const POCKET_IDS: readonly PocketId[] = [
  'headLeft',
  'sideLeft',
  'footLeft',
  'footRight',
  'sideRight',
  'headRight',
];

export interface Pocket {
  readonly id: PocketId;
  readonly kind: 'corner' | 'side';
  /** Jaw points: where each cushion nose line meets the pocket facing. */
  readonly jaws: readonly [Vec2, Vec2];
  /** Midpoint of the jaws. */
  readonly mouth: Vec2;
  /** Unit normal pointing from the mouth into the table. */
  readonly inward: Vec2;
  /** Mouth width, jaw to jaw. */
  readonly width: number;
  /** Point the object ball is aimed at: slightly past the mouth, into the pocket. */
  readonly aim: Vec2;
}

/** Aim point depth past the mouth line, as a fraction of ball radius. See SPEC §7.2. */
const AIM_DEPTH_FRACTION = 0.3;

function makePocket(
  id: PocketId,
  kind: Pocket['kind'],
  jawA: Vec2,
  jawB: Vec2,
  inward: Vec2,
  ballRadius: number,
): Pocket {
  const mouth = scale(add(jawA, jawB), 0.5);
  const width = Math.hypot(jawA.x - jawB.x, jawA.y - jawB.y);
  const n = normalize(inward);
  return {
    id,
    kind,
    jaws: [jawA, jawB],
    mouth,
    inward: n,
    width,
    aim: sub(mouth, scale(n, AIM_DEPTH_FRACTION * ballRadius)),
  };
}

/** The six pockets of a table, in the order of POCKET_IDS. */
export function computePockets(spec: TableSpec): readonly Pocket[] {
  const hx = spec.length / 2;
  const hy = spec.width / 2;
  const a = spec.cornerMouth / Math.SQRT2;
  const s = spec.sideMouth / 2;
  const r = spec.ballRadius;
  const corner = (id: PocketId, sx: 1 | -1, sy: 1 | -1): Pocket =>
    makePocket(
      id,
      'corner',
      { x: sx * (hx - a), y: sy * hy },
      { x: sx * hx, y: sy * (hy - a) },
      { x: -sx, y: -sy },
      r,
    );
  const side = (id: PocketId, sy: 1 | -1): Pocket =>
    makePocket(id, 'side', { x: -s, y: sy * hy }, { x: s, y: sy * hy }, { x: 0, y: -sy }, r);
  return [
    corner('headLeft', -1, 1),
    side('sideLeft', 1),
    corner('footLeft', 1, 1),
    corner('footRight', 1, -1),
    side('sideRight', -1),
    corner('headRight', -1, -1),
  ];
}

export function getPocket(pockets: readonly Pocket[], id: PocketId): Pocket {
  const p = pockets.find((q) => q.id === id);
  if (p === undefined) throw new Error(`unknown pocket ${id}`);
  return p;
}
