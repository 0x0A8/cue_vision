/**
 * Constant-velocity Kalman filter in the table plane (SPEC §6.8). State (x, y, vx, vy) in mm
 * and mm/s; white-acceleration process noise with spectral density q (mm²/s³). Pure TS.
 */

export interface KalmanOptions {
  /** Process noise spectral density of the acceleration, mm²/s³. */
  readonly q: number;
  /** Measurement noise standard deviation, mm. */
  readonly measSigma: number;
  /** Initial position standard deviation, mm. */
  readonly posSigma0: number;
  /** Initial velocity standard deviation, mm/s. */
  readonly velSigma0: number;
}

export const DEFAULT_KALMAN: KalmanOptions = {
  q: 4e6,
  measSigma: 2,
  posSigma0: 2,
  velSigma0: 50,
};

export class CvKalman {
  /** State x, y, vx, vy. */
  readonly s = new Float64Array(4);
  /** Covariance, row-major 4 × 4. */
  readonly P = new Float64Array(16);
  private readonly opts: KalmanOptions;

  constructor(x: number, y: number, opts: KalmanOptions = DEFAULT_KALMAN, vx = 0, vy = 0) {
    this.opts = opts;
    this.s[0] = x;
    this.s[1] = y;
    this.s[2] = vx;
    this.s[3] = vy;
    const p2 = opts.posSigma0 ** 2;
    const v2 = opts.velSigma0 ** 2;
    this.P[0] = p2;
    this.P[5] = p2;
    this.P[10] = v2;
    this.P[15] = v2;
  }

  get x(): number {
    return this.s[0] as number;
  }
  get y(): number {
    return this.s[1] as number;
  }
  get vx(): number {
    return this.s[2] as number;
  }
  get vy(): number {
    return this.s[3] as number;
  }
  get speed(): number {
    return Math.hypot(this.vx, this.vy);
  }
  /** Position standard deviation (sqrt of the mean of the two position variances), mm. */
  get posSigma(): number {
    return Math.sqrt(((this.P[0] as number) + (this.P[5] as number)) / 2);
  }

  /** Predict forward by dt seconds: x ← F x, P ← F P Fᵀ + Q. */
  predict(dt: number): void {
    if (!(dt > 0)) return;
    const s = this.s;
    s[0] = (s[0] as number) + dt * (s[2] as number);
    s[1] = (s[1] as number) + dt * (s[3] as number);
    const P = this.P;
    // Blocks P = [[A, B], [Bᵀ, C]] (position, velocity); F = [[I, dt·I], [0, I]] gives
    // F P Fᵀ = [[A + dt(B + Bᵀ) + dt² C, B + dt C], [Bᵀ + dt C, C]].
    const n = new Float64Array(16);
    const at = (r: number, c: number): number => P[r * 4 + c] as number;
    for (let i = 0; i < 2; i++) {
      for (let j = 0; j < 2; j++) {
        const A = at(i, j);
        const B = at(i, j + 2);
        const Bt = at(i + 2, j);
        const C = at(i + 2, j + 2);
        n[i * 4 + j] = A + dt * (B + Bt) + dt * dt * C;
        n[i * 4 + j + 2] = B + dt * C;
        n[(i + 2) * 4 + j] = Bt + dt * C;
        n[(i + 2) * 4 + j + 2] = C;
      }
    }
    const q = this.opts.q;
    const q11 = (q * dt ** 3) / 3;
    const q12 = (q * dt ** 2) / 2;
    const q22 = q * dt;
    n[0] = (n[0] as number) + q11;
    n[5] = (n[5] as number) + q11;
    n[2] = (n[2] as number) + q12;
    n[8] = (n[8] as number) + q12;
    n[7] = (n[7] as number) + q12;
    n[13] = (n[13] as number) + q12;
    n[10] = (n[10] as number) + q22;
    n[15] = (n[15] as number) + q22;
    P.set(n);
  }

  /** Innovation covariance S = H P Hᵀ + R (2 × 2) for a measurement with sigma `r`. */
  innovationCov(r = this.opts.measSigma): [number, number, number] {
    const r2 = r * r;
    return [(this.P[0] as number) + r2, this.P[1] as number, (this.P[5] as number) + r2];
  }

  /** Squared Mahalanobis distance of a position measurement from the prediction. */
  mahalanobis2(zx: number, zy: number, r = this.opts.measSigma): number {
    const [a, b, d] = this.innovationCov(r);
    const det = a * d - b * b;
    const ex = zx - this.x;
    const ey = zy - this.y;
    return (d * ex * ex - 2 * b * ex * ey + a * ey * ey) / det;
  }

  /** Position update with measurement (zx, zy) and sigma r (mm). */
  update(zx: number, zy: number, r = this.opts.measSigma): void {
    const [a, b, d] = this.innovationCov(r);
    const det = a * d - b * b;
    const ia = d / det;
    const ib = -b / det;
    const id = a / det;
    const P = this.P;
    // K = P Hᵀ S⁻¹ : 4 × 2, using columns 0 and 1 of P.
    const K = new Float64Array(8);
    for (let i = 0; i < 4; i++) {
      const p0 = P[i * 4] as number;
      const p1 = P[i * 4 + 1] as number;
      K[i * 2] = p0 * ia + p1 * ib;
      K[i * 2 + 1] = p0 * ib + p1 * id;
    }
    const ex = zx - this.x;
    const ey = zy - this.y;
    for (let i = 0; i < 4; i++) {
      this.s[i] = (this.s[i] as number) + (K[i * 2] as number) * ex + (K[i * 2 + 1] as number) * ey;
    }
    // P ← (I − K H) P: row i loses K[i,0]·P[0,:] + K[i,1]·P[1,:].
    const row0 = P.slice(0, 4);
    const row1 = P.slice(4, 8);
    for (let i = 0; i < 4; i++) {
      const k0 = K[i * 2] as number;
      const k1 = K[i * 2 + 1] as number;
      for (let j = 0; j < 4; j++) {
        P[i * 4 + j] = (P[i * 4 + j] as number) - k0 * (row0[j] as number) - k1 * (row1[j] as number);
      }
    }
    // Keep it symmetric against round-off.
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const m = ((P[i * 4 + j] as number) + (P[j * 4 + i] as number)) / 2;
        P[i * 4 + j] = m;
        P[j * 4 + i] = m;
      }
    }
  }

  /** Reset position (and velocity) with fresh uncertainty, e.g. after a collision. */
  reset(x: number, y: number, vx: number, vy: number, posSigma: number, velSigma: number): void {
    this.s[0] = x;
    this.s[1] = y;
    this.s[2] = vx;
    this.s[3] = vy;
    this.P.fill(0);
    this.P[0] = posSigma ** 2;
    this.P[5] = posSigma ** 2;
    this.P[10] = velSigma ** 2;
    this.P[15] = velSigma ** 2;
  }
}
