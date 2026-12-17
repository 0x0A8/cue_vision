/**
 * Sub-pixel ball refinement (SPEC §6.5.5). Edge points come from radial profiles of the colour
 * difference to the background, D = |I − B| (RGB): along each ray the edge is the steepest
 * drop of D, which sits at the silhouette for any symmetric blur, independently of the
 * threshold. Rays are cast in footprint-normalised coordinates (the predicted silhouette
 * ellipse becomes a circle of radius b), then a RANSAC + algebraic (Kåsa) + Gauss-Newton
 * geometric circle fit gives the silhouette centre. Pure TS.
 */

/** Predicted silhouette footprint in rectified pixels; `angle` = major axis in pixel frame. */
export interface Footprint {
  readonly a: number;
  readonly b: number;
  readonly angle: number;
}

export interface ImageAccess {
  readonly width: number;
  readonly height: number;
  /** RGBA of the rectified image. */
  readonly rgba: Uint8Array;
  /** Background RGB (3 floats per pixel). */
  readonly bg: Float32Array;
  /** Detection mask (1 inside). */
  readonly mask: Uint8Array;
}

/** Normalised (footprint frame) offset → rectified pixel offset. */
export function fromNormalized(fp: Footprint, q1: number, q2: number): { du: number; dv: number } {
  const c = Math.cos(fp.angle);
  const s = Math.sin(fp.angle);
  const m = (q1 * fp.a) / fp.b;
  return { du: c * m - s * q2, dv: s * m + c * q2 };
}

/** Rectified pixel offset → normalised offset. */
export function toNormalized(fp: Footprint, du: number, dv: number): { q1: number; q2: number } {
  const c = Math.cos(fp.angle);
  const s = Math.sin(fp.angle);
  return { q1: ((c * du + s * dv) * fp.b) / fp.a, q2: -s * du + c * dv };
}

function diffAt(img: ImageAccess, u: number, v: number): number {
  const W = img.width;
  const u0 = Math.floor(u);
  const v0 = Math.floor(v);
  if (u0 < 0 || v0 < 0 || u0 + 1 >= W || v0 + 1 >= img.height) return -1;
  const tu = u - u0;
  const tv = v - v0;
  let acc = 0;
  for (let c = 0; c < 3; c++) {
    const i00 = v0 * W + u0;
    const p =
      (1 - tv) * ((1 - tu) * ((img.rgba[i00 * 4 + c] as number) - (img.bg[i00 * 3 + c] as number)) +
        tu * ((img.rgba[(i00 + 1) * 4 + c] as number) - (img.bg[(i00 + 1) * 3 + c] as number))) +
      tv * ((1 - tu) * ((img.rgba[(i00 + W) * 4 + c] as number) - (img.bg[(i00 + W) * 3 + c] as number)) +
        tu * ((img.rgba[(i00 + W + 1) * 4 + c] as number) - (img.bg[(i00 + W + 1) * 3 + c] as number)));
    acc += p * p;
  }
  return Math.sqrt(acc);
}

export interface EdgePoints {
  /** Normalised coordinates relative to the candidate centre. */
  readonly q1: Float64Array;
  readonly q2: Float64Array;
  readonly n: number;
  readonly rays: number;
}

/**
 * Edge points on `rays` radial profiles around candidate centre (u, v). minDrop: minimum
 * contrast (D units) of a valid edge.
 */
export function radialEdges(
  img: ImageAccess,
  u: number,
  v: number,
  fp: Footprint,
  rays = 48,
  minDrop = 12,
): EdgePoints {
  const q1 = new Float64Array(rays);
  const q2 = new Float64Array(rays);
  let n = 0;
  const b = fp.b;
  const step = 0.5;
  const s0 = 0.55 * b;
  const s1 = 1.5 * b;
  const ns = Math.floor((s1 - s0) / step) + 1;
  const prof = new Float64Array(ns);
  const sm = new Float64Array(ns);
  for (let k = 0; k < rays; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / rays;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    let len = ns;
    for (let j = 0; j < ns; j++) {
      const s = s0 + j * step;
      const d = fromNormalized(fp, s * ct, s * st);
      const pu = u + d.du;
      const pv = v + d.dv;
      const mi = Math.round(pv) * img.width + Math.round(pu);
      const val = diffAt(img, pu, pv);
      if (val < 0 || !img.mask[mi]) {
        len = j;
        break;
      }
      prof[j] = val;
    }
    if (len < 5) continue;
    for (let j = 0; j < len; j++) {
      const a0 = prof[Math.max(0, j - 1)] as number;
      const a2 = prof[Math.min(len - 1, j + 1)] as number;
      sm[j] = 0.25 * a0 + 0.5 * (prof[j] as number) + 0.25 * a2;
    }
    // Outermost strong drop in [0.65 b, 1.4 b]: the silhouette is where D falls to the cloth
    // level; inner drops are shading inside the ball (lit top → shaded underside).
    let gmax = 0;
    const jLo = Math.max(1, Math.ceil((0.65 * b - s0) / step));
    const jHi = Math.min(len - 2, Math.floor((1.4 * b - s0) / step));
    for (let j = jLo; j <= jHi; j++) gmax = Math.max(gmax, (sm[j - 1] as number) - (sm[j + 1] as number));
    let bj = -1;
    let best = 0;
    for (let j = jHi; j >= jLo; j--) {
      const g = (sm[j - 1] as number) - (sm[j + 1] as number);
      if (g >= 0.5 * gmax && g > 0) {
        // Climb to the local maximum of this drop.
        let jj = j;
        while (jj - 1 >= jLo && (sm[jj - 2] as number) - (sm[jj] as number) > (sm[jj - 1] as number) - (sm[jj + 1] as number)) jj--;
        bj = jj;
        best = (sm[jj - 1] as number) - (sm[jj + 1] as number);
        break;
      }
    }
    if (bj < 0) continue;
    // Contrast across the edge: inside level minus outside level.
    const inside = sm[Math.max(0, bj - 3)] as number;
    const outside = sm[Math.min(len - 1, bj + 3)] as number;
    if (inside - outside < minDrop) continue;
    // Parabolic sub-sample peak of the gradient.
    const gm = (sm[bj - 2 < 0 ? 0 : bj - 2] as number) - (sm[bj] as number);
    const gp = (sm[bj] as number) - (sm[Math.min(len - 1, bj + 2)] as number);
    const den = gm - 2 * best + gp;
    const off = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (gm - gp)) / den)) : 0;
    const s = s0 + (bj + off) * step;
    q1[n] = s * ct;
    q2[n] = s * st;
    n++;
  }
  return { q1, q2, n, rays };
}

export interface CircleFit {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
  readonly inliers: number;
}

/** Algebraic (Kåsa) circle fit on the points selected by `use` (all when omitted). */
export function kasaFit(x: Float64Array, y: Float64Array, n: number, use?: Uint8Array): CircleFit | null {
  let sx = 0;
  let sy = 0;
  let m = 0;
  for (let i = 0; i < n; i++) {
    if (use && !use[i]) continue;
    sx += x[i] as number;
    sy += y[i] as number;
    m++;
  }
  if (m < 3) return null;
  const mx = sx / m;
  const my = sy / m;
  let suu = 0;
  let svv = 0;
  let suv = 0;
  let suuu = 0;
  let svvv = 0;
  let suvv = 0;
  let svuu = 0;
  for (let i = 0; i < n; i++) {
    if (use && !use[i]) continue;
    const u = (x[i] as number) - mx;
    const v = (y[i] as number) - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-12) return null;
  const r1 = 0.5 * (suuu + suvv);
  const r2 = 0.5 * (svvv + svuu);
  const uc = (r1 * svv - r2 * suv) / det;
  const vc = (r2 * suu - r1 * suv) / det;
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / m);
  return { cx: uc + mx, cy: vc + my, r, inliers: m };
}

/** Gauss-Newton geometric fit; with `fixedR` only the centre moves. */
export function geometricFit(
  x: Float64Array,
  y: Float64Array,
  n: number,
  init: CircleFit,
  use?: Uint8Array,
  fixedR?: number,
): CircleFit {
  let cx = init.cx;
  let cy = init.cy;
  let r = fixedR ?? init.r;
  for (let it = 0; it < 10; it++) {
    // Normal equations J^T J δ = −J^T res, residual = |p − c| − r.
    let a11 = 0;
    let a12 = 0;
    let a13 = 0;
    let a22 = 0;
    let a23 = 0;
    let a33 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (use && !use[i]) continue;
      const dx = (x[i] as number) - cx;
      const dy = (y[i] as number) - cy;
      const d = Math.hypot(dx, dy);
      if (d < 1e-9) continue;
      const j1 = -dx / d;
      const j2 = -dy / d;
      const res = d - r;
      a11 += j1 * j1;
      a12 += j1 * j2;
      a22 += j2 * j2;
      a13 -= j1;
      a23 -= j2;
      a33 += 1;
      b1 -= j1 * res;
      b2 -= j2 * res;
      b3 += res;
      m++;
    }
    if (m < 3) break;
    let d1: number;
    let d2: number;
    let d3 = 0;
    if (fixedR !== undefined) {
      const det = a11 * a22 - a12 * a12;
      if (Math.abs(det) < 1e-12) break;
      d1 = (b1 * a22 - b2 * a12) / det;
      d2 = (a11 * b2 - a12 * b1) / det;
    } else {
      // 3 × 3 solve by Cramer's rule.
      const det =
        a11 * (a22 * a33 - a23 * a23) - a12 * (a12 * a33 - a23 * a13) + a13 * (a12 * a23 - a22 * a13);
      if (Math.abs(det) < 1e-12) break;
      d1 = (b1 * (a22 * a33 - a23 * a23) - a12 * (b2 * a33 - a23 * b3) + a13 * (b2 * a23 - a22 * b3)) / det;
      d2 = (a11 * (b2 * a33 - a23 * b3) - b1 * (a12 * a33 - a23 * a13) + a13 * (a12 * b3 - b2 * a13)) / det;
      d3 = (a11 * (a22 * b3 - b2 * a23) - a12 * (a12 * b3 - b2 * a13) + b1 * (a12 * a23 - a22 * a13)) / det;
    }
    cx += d1;
    cy += d2;
    r += d3;
    if (Math.abs(d1) + Math.abs(d2) + Math.abs(d3) < 1e-4) break;
  }
  let m = 0;
  for (let i = 0; i < n; i++) if (!use || use[i]) m++;
  return { cx, cy, r, inliers: m };
}

function circleFrom3(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
): { cx: number; cy: number; r: number } | null {
  const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = x1 * x1 + y1 * y1;
  const s2 = x2 * x2 + y2 * y2;
  const s3 = x3 * x3 + y3 * y3;
  const cx = (s1 * (y2 - y3) + s2 * (y3 - y1) + s3 * (y1 - y2)) / d;
  const cy = (s1 * (x3 - x2) + s2 * (x1 - x3) + s3 * (x2 - x1)) / d;
  return { cx, cy, r: Math.hypot(x1 - cx, y1 - cy) };
}

/**
 * Robust circle fit to edge points around a footprint of radius b: RANSAC (deterministic
 * sampling) on circles with radius in [0.8 b, 1.2 b], then Kåsa + Gauss-Newton on the inliers.
 * With fewer than 60% of the rays valid the radius is fixed to b (short arcs make the radius
 * ill-conditioned). Returns null when the points do not support a circle.
 */
export function robustCircle(pts: EdgePoints, b: number): CircleFit | null {
  const { q1, q2, n } = pts;
  if (n < 6) return null;
  const tol = Math.max(0.6, 0.1 * b);
  const use = new Uint8Array(n);
  let bestCount = 0;
  let best: { cx: number; cy: number } | null = null;
  let seed = 0x9e3779b9;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const iters = 60;
  for (let it = 0; it < iters; it++) {
    const i = Math.floor(rnd() * n);
    const j = Math.floor(rnd() * n);
    const k = Math.floor(rnd() * n);
    if (i === j || j === k || i === k) continue;
    const c = circleFrom3(q1[i] as number, q2[i] as number, q1[j] as number, q2[j] as number, q1[k] as number, q2[k] as number);
    if (!c || c.r < 0.8 * b || c.r > 1.2 * b) continue;
    let cnt = 0;
    for (let p = 0; p < n; p++) {
      if (Math.abs(Math.hypot((q1[p] as number) - c.cx, (q2[p] as number) - c.cy) - c.r) < tol) cnt++;
    }
    if (cnt > bestCount) {
      bestCount = cnt;
      best = c;
    }
  }
  // Fixed-radius hypothesis from the origin (the candidate centre) as a fallback seed.
  let originCount = 0;
  for (let p = 0; p < n; p++) if (Math.abs(Math.hypot(q1[p] as number, q2[p] as number) - b) < tol * 1.5) originCount++;
  if (!best || originCount > bestCount) {
    best = { cx: 0, cy: 0 };
    bestCount = originCount;
  }
  if (bestCount < 5) return null;
  for (let p = 0; p < n; p++) {
    use[p] = Math.abs(Math.hypot((q1[p] as number) - best.cx, (q2[p] as number) - best.cy) - b) < tol * 1.5 ? 1 : 0;
  }
  const freeRadius = n >= 0.6 * pts.rays;
  let fit: CircleFit = { cx: best.cx, cy: best.cy, r: b, inliers: bestCount };
  if (freeRadius) {
    const k = kasaFit(q1, q2, n, use);
    if (k && k.r > 0.8 * b && k.r < 1.2 * b) fit = geometricFit(q1, q2, n, k, use);
    if (!(fit.r > 0.85 * b && fit.r < 1.15 * b)) fit = geometricFit(q1, q2, n, { cx: best.cx, cy: best.cy, r: b, inliers: 0 }, use, b);
  } else {
    fit = geometricFit(q1, q2, n, fit, use, b);
  }
  // Re-select inliers around the final circle and polish once.
  let m = 0;
  for (let p = 0; p < n; p++) {
    const ok = Math.abs(Math.hypot((q1[p] as number) - fit.cx, (q2[p] as number) - fit.cy) - fit.r) < tol;
    use[p] = ok ? 1 : 0;
    if (ok) m++;
  }
  if (m < 5) return null;
  fit = freeRadius ? geometricFit(q1, q2, n, fit, use) : geometricFit(q1, q2, n, fit, use, b);
  if (!(fit.r > 0.8 * b && fit.r < 1.2 * b)) fit = geometricFit(q1, q2, n, { ...fit, r: b }, use, b);
  return { ...fit, inliers: m };
}
