/**
 * Minimum-cost assignment (Hungarian / Kuhn-Munkres with potentials, O(n² m)) for a
 * rectangular cost matrix with n rows ≤ m columns. Every row is assigned to a distinct column.
 * Pure TS, no allocation beyond O(n + m) per solve.
 */

export interface Assignment {
  /** Column assigned to each row. */
  readonly rowToCol: readonly number[];
  /** Sum of the assigned costs. */
  readonly cost: number;
}

/**
 * Solve min Σ cost[i][rowToCol[i]]. `cost` is row-major with `rows` × `cols` entries
 * (rows ≤ cols). Forbidden pairings should carry a large finite cost (not Infinity).
 */
export function solveAssignment(cost: Float64Array | readonly number[], rows: number, cols: number): Assignment {
  if (rows > cols) throw new Error('assignment needs rows <= cols');
  if (cost.length < rows * cols) throw new Error('cost matrix too small');
  if (rows === 0) return { rowToCol: [], cost: 0 };
  // 1-based arrays as in the classic formulation; p[j] = row matched to column j (0 = none).
  const u = new Float64Array(rows + 1);
  const v = new Float64Array(cols + 1);
  const p = new Int32Array(cols + 1);
  const way = new Int32Array(cols + 1);
  const minv = new Float64Array(cols + 1);
  const used = new Uint8Array(cols + 1);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    minv.fill(Infinity);
    used.fill(0);
    do {
      used[j0] = 1;
      const i0 = p[j0] as number;
      let delta = Infinity;
      let j1 = 0;
      const base = (i0 - 1) * cols;
      const ui0 = u[i0] as number;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = (cost[base + j - 1] as number) - ui0 - (v[j] as number);
        if (cur < (minv[j] as number)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if ((minv[j] as number) < delta) {
          delta = minv[j] as number;
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          const r = p[j] as number;
          u[r] = (u[r] as number) + delta;
          v[j] = (v[j] as number) - delta;
        } else {
          minv[j] = (minv[j] as number) - delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0] as number;
      p[j0] = p[j1] as number;
      j0 = j1;
    } while (j0 !== 0);
  }
  const rowToCol = new Array<number>(rows).fill(-1);
  let total = 0;
  for (let j = 1; j <= cols; j++) {
    const r = p[j] as number;
    if (r > 0) {
      rowToCol[r - 1] = j - 1;
      total += cost[(r - 1) * cols + j - 1] as number;
    }
  }
  return { rowToCol, cost: total };
}
