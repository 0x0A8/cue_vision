/**
 * A multi-format fixture league with hand-computed expectations (see dashboard.test.ts):
 *   s1  singles   alice v bob            g1 (alice wins), g2 (bob wins)
 *   s2  doubles   alice+carol v bob+dan  g3 (alice+carol win; carol breaks)
 *   s3  solo      alice                  g4 (cleared)
 *   s4  rotation  alice, bob, carol      g5 a-b (bob), g6 b-c (carol), g7 a-c (alice), g8 abandoned
 */
import type { ShotFacts } from '../../records.ts';
import { ALL, SOLIDS, STRIPES, ball, game, grid, rack, table, without } from './builders.ts';

export const T1 = 1_000_000;
export const T2 = 2_000_000;
export const T3 = 3_000_000;
export const T4 = 4_000_000;

const A = 'alice';
const B = 'bob';
const C = 'carol';
const D = 'dan';

export const g1 = game({
  id: 'g1',
  sessionId: 's1',
  format: 'singles',
  playerIds: [A, B],
  breakerId: A,
  winnerIds: [A],
  startedAt: T1,
});
export const g2 = game({
  id: 'g2',
  sessionId: 's1',
  index: 1,
  format: 'singles',
  playerIds: [A, B],
  breakerId: B,
  winnerIds: [B],
  startedAt: T1 + 200_000,
});
export const g3 = game({
  id: 'g3',
  sessionId: 's2',
  format: 'doubles',
  playerIds: [A, C, B, D],
  teams: { A: [A, C], B: [B, D] },
  breakerId: C,
  winnerIds: [A, C],
  startedAt: T2,
});
export const g4 = game({
  id: 'g4',
  sessionId: 's3',
  format: 'solo',
  playerIds: [A],
  breakerId: A,
  winnerIds: [A],
  endReason: 'soloCleared',
  startedAt: T3,
});
export const g5 = game({
  id: 'g5',
  sessionId: 's4',
  format: 'rotation',
  playerIds: [A, B],
  breakerId: A,
  winnerIds: [B],
  startedAt: T4,
});
export const g6 = game({
  id: 'g6',
  sessionId: 's4',
  index: 1,
  format: 'rotation',
  playerIds: [B, C],
  breakerId: C,
  winnerIds: [C],
  startedAt: T4 + 100_000,
});
export const g7 = game({
  id: 'g7',
  sessionId: 's4',
  index: 2,
  format: 'rotation',
  playerIds: [A, C],
  breakerId: C,
  winnerIds: [A],
  startedAt: T4 + 200_000,
});
export const g8 = game({
  id: 'g8',
  sessionId: 's4',
  index: 3,
  format: 'rotation',
  playerIds: [A, B],
  breakerId: B,
  winnerIds: [],
  startedAt: T4 + 300_000,
});

/** A table where solids 3 and 4 are 60 mm apart (a cluster). */
const clustered = table(
  ball(0, -500, -300),
  ball(3, 0, 0),
  ball(4, 60, 0),
  ball(8, 400, 200),
  ball(12, -300, 300),
);

export const games = [g1, g2, g3, g4, g5, g6, g7, g8];

export const shots: ShotFacts[] = [
  ...rack(g1, [
    { by: A, pocketed: [1, 9], after: grid(without(ALL, [1, 9]), 200), p: 0.6 },
    { by: A, legal: SOLIDS, pocketed: [2], p: 0.8 },
    { by: A, legal: SOLIDS, p: 0.9, nextSigma: 1.2, aimErrorDeg: 8 },
    { by: B, legal: STRIPES, pocketed: [10], p: 0.5 },
    { by: B, legal: STRIPES, p: 0.3 },
    { by: A, legal: [8], pocketed: [8], won: true },
  ]),
  ...rack(g2, [
    { by: B, after: grid(ALL, 150) },
    { by: A, pocketed: [3], p: 0.7, legalNext: SOLIDS },
    { by: A, legal: SOLIDS, scratch: true },
    { by: B, legal: [8], pocketed: [8], won: true },
  ]),
  ...rack(g3, [
    { by: C, after: grid(ALL, 120) },
    { by: B, after: clustered, p: 0.75 },
    { by: A, pocketed: [4], p: 0.4, aimErrorDeg: -0.5 },
    { by: A, legal: SOLIDS, p: 0.2 },
    { by: D, legal: STRIPES, pocketed: [12] },
    { by: D, legal: STRIPES, fouls: ['wrongBallFirst'] },
    { by: C, legal: [8], pocketed: [8], won: true },
  ]),
  ...rack(g4, [
    { by: A, pocketed: [5], after: grid(without(ALL, [5]), 100), p: 0.5, continued: true },
    { by: A, p: 0.1, continued: true },
    { by: A, pocketed: [6], won: true, continued: false },
  ]),
  ...rack(g5, [
    { by: A, after: grid(ALL, 180) },
    { by: B, legal: [8], pocketed: [8], won: true },
  ]),
  ...rack(g6, [
    { by: C, pocketed: [2, 10], after: grid(without(ALL, [2, 10]), 160), p: 0.9 },
    { by: C, legal: [8], pocketed: [8], won: true },
  ]),
  ...rack(g7, [
    { by: C, after: grid(ALL, 140) },
    { by: A, pocketed: [1], p: 0.65, aimErrorDeg: 1.5 },
    { by: A, legal: [8], pocketed: [8], won: true },
  ]),
];
