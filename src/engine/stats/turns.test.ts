import { describe, expect, it } from 'vitest';
import { game, rack } from './fixtures/builders.ts';
import { groupTurns } from './turns.ts';

describe('groupTurns', () => {
  const g1 = game({
    id: 'x1',
    sessionId: 's',
    format: 'singles',
    playerIds: ['a', 'b'],
    breakerId: 'a',
    winnerIds: ['a'],
    startedAt: 0,
  });
  const g2 = { ...g1, id: 'x2', startedAt: 100_000 };
  const r1 = rack(g1, [{ by: 'a' }, { by: 'a' }, { by: 'b' }, { by: 'a' }, { by: 'a' }]);
  const r2 = rack(g2, [{ by: 'b' }, { by: 'a' }]);

  it('splits on shooter changes within a game, ordering shots by index', () => {
    const turns = groupTurns(
      [...r2, r1[3], r1[0], r1[2], r1[4], r1[1]].filter((s) => s !== undefined),
    );
    expect(turns.map((t) => [t.gameId, t.shooterId, t.shots.map((s) => s.index)])).toEqual([
      ['x2', 'b', [0]],
      ['x2', 'a', [1]],
      ['x1', 'a', [0, 1]],
      ['x1', 'b', [2]],
      ['x1', 'a', [3, 4]],
    ]);
    const t = turns[4];
    expect(t?.first.index).toBe(3);
    expect(t?.last.index).toBe(4);
    expect(t?.sessionId).toBe('s');
    expect(t?.format).toBe('singles');
  });

  it('is empty without shots', () => {
    expect(groupTurns([])).toEqual([]);
  });
});
