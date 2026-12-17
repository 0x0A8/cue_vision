/** Small dense linear algebra for the calibration solvers (row-major Float64Arrays). */

/**
 * Solve A x = b for square A (n × n, row-major) by Gaussian elimination with partial pivoting.
 * Returns null when A is (numerically) singular. A and b are not modified.
 */
export function solveLinear(A: ArrayLike<number>, b: ArrayLike<number>, n: number): Float64Array | null {
  const M = Float64Array.from(A);
  const x = Float64Array.from(b);
  let scale = 0;
  for (let i = 0; i < n * n; i++) scale = Math.max(scale, Math.abs(M[i] as number));
  const eps = 1e-13 * (scale || 1);
  for (let c = 0; c < n; c++) {
    let p = c;
    let best = Math.abs(M[c * n + c] as number);
    for (let r = c + 1; r < n; r++) {
      const v = Math.abs(M[r * n + c] as number);
      if (v > best) {
        best = v;
        p = r;
      }
    }
    if (best <= eps) return null;
    if (p !== c) {
      for (let k = 0; k < n; k++) {
        const t = M[c * n + k] as number;
        M[c * n + k] = M[p * n + k] as number;
        M[p * n + k] = t;
      }
      const t = x[c] as number;
      x[c] = x[p] as number;
      x[p] = t;
    }
    const piv = M[c * n + c] as number;
    for (let r = c + 1; r < n; r++) {
      const f = (M[r * n + c] as number) / piv;
      if (f === 0) continue;
      for (let k = c; k < n; k++) M[r * n + k] = (M[r * n + k] as number) - f * (M[c * n + k] as number);
      x[r] = (x[r] as number) - f * (x[c] as number);
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r] as number;
    for (let k = r + 1; k < n; k++) s -= (M[r * n + k] as number) * (x[k] as number);
    x[r] = s / (M[r * n + r] as number);
  }
  return x;
}

/** Normal equations of a linear least-squares problem: returns (AᵀA, Aᵀb) for A (m × n). */
export function normalEquations(
  A: ArrayLike<number>,
  b: ArrayLike<number>,
  m: number,
  n: number,
): { ata: Float64Array; atb: Float64Array } {
  const ata = new Float64Array(n * n);
  const atb = new Float64Array(n);
  for (let r = 0; r < m; r++) {
    const br = b[r] as number;
    for (let i = 0; i < n; i++) {
      const ai = A[r * n + i] as number;
      if (ai === 0) continue;
      atb[i] = (atb[i] as number) + ai * br;
      for (let j = i; j < n; j++) ata[i * n + j] = (ata[i * n + j] as number) + ai * (A[r * n + j] as number);
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) ata[i * n + j] = ata[j * n + i] as number;
  return { ata, atb };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  const s = values.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
}
