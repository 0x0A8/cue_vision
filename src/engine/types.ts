/** 2D point/vector in table millimetres. */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** 0 = cue ball, 1-7 solids, 8 eight ball, 9-15 stripes. */
export type BallId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15;

export const ALL_BALL_IDS: readonly BallId[] = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];

export type BallKind = 'cue' | 'solid' | 'eight' | 'stripe';

export function ballKind(id: BallId): BallKind {
  if (id === 0) return 'cue';
  if (id === 8) return 'eight';
  return id < 8 ? 'solid' : 'stripe';
}

/** Colour group shared by n and n+8 (1/9 yellow, 2/10 blue, ...). Cue and eight have their own. */
export type BallColorGroup =
  'white' | 'yellow' | 'blue' | 'red' | 'purple' | 'orange' | 'green' | 'maroon' | 'black';

const GROUPS: readonly BallColorGroup[] = [
  'white',
  'yellow',
  'blue',
  'red',
  'purple',
  'orange',
  'green',
  'maroon',
  'black',
];

export function ballColorGroup(id: BallId): BallColorGroup {
  const g = GROUPS[id <= 8 ? id : id - 8];
  /* v8 ignore next */
  if (g === undefined) throw new Error(`invalid ball id ${String(id)}`);
  return g;
}

export function isBallId(n: number): n is BallId {
  return Number.isInteger(n) && n >= 0 && n <= 15;
}

/** A ball position in table millimetres (centre at height R on the cloth). */
export interface BallPos {
  readonly id: BallId;
  readonly x: number;
  readonly y: number;
}

/** A ball as observed by vision (or placed in Sim Mode). confidence is 0..1. */
export interface BallObs extends BallPos {
  readonly confidence: number;
}

/** Balls on the table at a rest state. Pocketed balls are simply absent. */
export interface TableState {
  readonly balls: readonly BallObs[];
}
