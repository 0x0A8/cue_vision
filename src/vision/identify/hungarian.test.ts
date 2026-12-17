import { describe, expect, it } from 'vitest';
import { solveAssignment } from './hungarian.ts';

/** Seeded LCG (tests must be deterministic). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function bruteForce(cost: readonly number[], rows: number, cols: number): number {
  let best = Infinity;
  const used = new Array<boolean>(cols).fill(false);
  const rec = (i: number, acc: number): void => {
    if (i === rows) {
      best = Math.min(best, acc);
      return;
    }
    for (let j = 0; j < cols; j++) {
      if (used[j]) continue;
      used[j] = true;
      rec(i + 1, acc + (cost[i * cols + j] as number));
      used[j] = false;
    }
  };
  rec(0, 0);
  return best;
}

describe('solveAssignment', () => {
  it('matches brute force on random small matrices', () => {
    const rnd = lcg(42);
    for (let trial = 0; trial < 300; trial++) {
      const rows = 1 + Math.floor(rnd() * 6);
      const cols = rows + Math.floor(rnd() * 3);
      const cost: number[] = [];
      for (let k = 0; k < rows * cols; k++) {
        // Mix of continuous and tied integer costs, plus occasional forbidden entries.
        const r = rnd();
        cost.push(r < 0.1 ? 1e6 : trial % 2 === 0 ? Math.floor(rnd() * 5) : rnd() * 10 - 3);
      }
      const res = solveAssignment(cost, rows, cols);
      expect(res.cost).toBeCloseTo(bruteForce(cost, rows, cols), 9);
      // A valid assignment: distinct columns, cost consistent.
      expect(new Set(res.rowToCol).size).toBe(rows);
      const sum = res.rowToCol.reduce((acc, j, i) => acc + (cost[i * cols + j] as number), 0);
      expect(sum).toBeCloseTo(res.cost, 9);
    }
  });

  it('handles the empty and degenerate cases', () => {
    expect(solveAssignment([], 0, 3)).toEqual({ rowToCol: [], cost: 0 });
    expect(solveAssignment([5], 1, 1)).toEqual({ rowToCol: [0], cost: 5 });
    expect(() => solveAssignment([1, 2], 2, 1)).toThrow(/rows <= cols/);
    expect(() => solveAssignment([1], 1, 2)).toThrow(/too small/);
  });

  it('accepts typed arrays', () => {
    const c = Float64Array.from([4, 1, 3, 2, 0, 5, 3, 2, 2]);
    const res = solveAssignment(c, 3, 3);
    expect(res.cost).toBe(5);
    expect(res.rowToCol).toEqual([1, 0, 2]);
  });
});
