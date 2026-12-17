/**
 * Foreground components → ball candidates and occluders (SPEC §6.5.4-6.5.6).
 *
 * Each component is compared with the predicted single-ball footprint area A₁ at its location.
 * Candidates are maxima of the footprint coverage map (the component correlated with the
 * predicted silhouette ellipse) plus, for multi-ball clusters, HoughCircles on the
 * footprint-normalised grey ROI (in angled views the silhouette is an ellipse; an affine warp
 * turns it into a circle). A greedy pass picks non-overlapping candidates by marginal mask
 * gain; each must be backed by edge evidence (radial colour edges on the fitted circle) or a
 * Hough circle. What a component leaves unexplained decides whether it is an occluder.
 */
import type { CvMat, CvModule } from '../cv/types.ts';
import { sampleSilhouette, type SilhouetteGrid } from '../rectify/silhouette.ts';
import { toMm, type DetectGeometry } from './geometry.ts';
import { fromNormalized, radialEdges, robustCircle, toNormalized, type Footprint, type ImageAccess } from './refine.ts';

export interface Candidate {
  /** Silhouette (ellipse) centre, rectified px. */
  readonly u: number;
  readonly v: number;
  readonly fp: Footprint;
  /** Fraction of the footprint covered by foreground. */
  readonly coverage: number;
  /** Fraction of rays with an edge on the fitted circle. */
  readonly edgeSupport: number;
  /** Fitted radius / predicted (1 when the radius was fixed). */
  readonly radiusRatio: number;
  readonly inOccluder: boolean;
}

export interface BlobResult {
  readonly candidates: Candidate[];
  readonly occluded: boolean;
  /** Occluder pixels (component pixels not explained by balls), dilated by one ball diameter. */
  readonly occluderMask: Uint8Array | null;
  readonly components: number;
}

interface Component {
  readonly id: number;
  readonly area: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly cx: number;
  readonly cy: number;
}

/** Predicted footprint (rectified px) at a rectified pixel. */
export function footprintAt(geo: DetectGeometry, grid: SilhouetteGrid, u: number, v: number): Footprint {
  const p = toMm(geo, u, v);
  const e = sampleSilhouette(grid, p.x, p.y);
  const s = geo.g.pxPerMm;
  // Table angle (y up) → pixel angle (v down).
  return { a: Math.max(e.a, e.b) * s, b: Math.min(e.a, e.b) * s, angle: -e.angle };
}

function ellipseKernel(cv: CvModule, fp: Footprint): { mat: CvMat; half: number; area: number } {
  const half = Math.ceil(fp.a) + 1;
  const n = 2 * half + 1;
  const data = new Float32Array(n * n);
  let cnt = 0;
  const c = Math.cos(fp.angle);
  const s = Math.sin(fp.angle);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const du = i - half;
      const dv = j - half;
      const p = (c * du + s * dv) / fp.a;
      const q = (-s * du + c * dv) / fp.b;
      if (p * p + q * q <= 1) {
        data[j * n + i] = 1;
        cnt++;
      }
    }
  }
  for (let k = 0; k < n * n; k++) data[k] = (data[k] as number) / Math.max(1, cnt);
  return { mat: cv.matFromArray(n, n, cv.CV_32FC1, data), half, area: cnt };
}

function insideEllipse(fp: Footprint, du: number, dv: number, scale = 1): boolean {
  const q = toNormalized(fp, du, dv);
  return q.q1 * q.q1 + q.q2 * q.q2 <= fp.b * fp.b * scale * scale;
}

export interface BlobInputs {
  readonly cv: CvModule;
  readonly geo: DetectGeometry;
  readonly grid: SilhouetteGrid;
  /** Binary foreground (255/0). */
  readonly bin: CvMat;
  readonly img: ImageAccess;
  /** Grey rectified image, created on demand for Hough (cached by the caller). */
  readonly grey: () => CvMat;
}

interface Proposal {
  u: number;
  v: number;
  cov: number;
  hough: boolean;
}

export function analyzeBlobs(inp: BlobInputs): BlobResult {
  const { cv, geo, grid, bin } = inp;
  const W = geo.width;
  const H = geo.height;
  const labels = new cv.Mat();
  const stats = new cv.Mat();
  const cents = new cv.Mat();
  const out: Candidate[] = [];
  let occluded = false;
  let occ: Uint8Array | null = null;
  const R = geo.table.ballRadius;
  const s = geo.g.pxPerMm;
  const minSep = 1.7 * R * s;
  let nComp: number;
  try {
    const n = cv.connectedComponentsWithStats(bin, labels, stats, cents, 8, cv.CV_32S);
    nComp = n - 1;
    const lab = labels.data32S;
    const st = stats.data32S;
    const ce = cents.data64F;
    const bd = bin.data;
    for (let id = 1; id < n; id++) {
      const comp: Component = {
        id,
        x: st[id * 5] as number,
        y: st[id * 5 + 1] as number,
        w: st[id * 5 + 2] as number,
        h: st[id * 5 + 3] as number,
        area: st[id * 5 + 4] as number,
        cx: ce[id * 2] as number,
        cy: ce[id * 2 + 1] as number,
      };
      const fp = footprintAt(geo, grid, comp.cx, comp.cy);
      const A1 = Math.PI * fp.a * fp.b;
      if (comp.area < 0.2 * A1) continue;
      // Touches the mask edge?
      let edge = false;
      for (let v = comp.y; v < comp.y + comp.h && !edge; v++) {
        for (let u = comp.x; u < comp.x + comp.w; u++) {
          const i = v * W + u;
          if (lab[i] !== id) continue;
          if (u === 0 || v === 0 || u === W - 1 || v === H - 1 || !geo.mask[i - 1] || !geo.mask[i + 1] || !geo.mask[i - W] || !geo.mask[i + W]) {
            edge = true;
            break;
          }
        }
      }
      if (comp.area < (edge ? 0.25 : 0.4) * A1) continue;
      const res = analyzeComponent(inp, comp, fp, A1, edge, lab, minSep);
      const elongated = Math.max(comp.w, comp.h) > 3 * 2 * R * s && comp.area < 0.5 * Math.max(comp.w, comp.h) ** 2;
      const isOcc =
        res.residual > 1.5 * A1 ||
        (comp.area > 6 * A1 && res.residual > 0.15 * comp.area) ||
        (elongated && res.residual > 0.5 * A1) ||
        (edge && comp.area > 2 * A1 && res.residual > 0.6 * A1);
      if (isOcc) {
        occluded = true;
        occ ??= new Uint8Array(W * H);
        markOccluder(occ, lab, id, comp, res.accepted, geo, 2 * R * s);
      }
      for (const c of res.accepted) {
        if (isOcc) {
          // Inside an occluder blob only clearly separated, well-covered balls survive.
          const ring = ringFraction(bd, W, H, c);
          if (ring > 0.45 || c.coverage < 0.85 || c.edgeSupport < 0.35) continue;
        }
        out.push({ ...c, inOccluder: isOcc });
      }
    }
  } finally {
    labels.delete();
    stats.delete();
    cents.delete();
  }
  return { candidates: out, occluded, occluderMask: occ, components: nComp };
}

function ringFraction(bd: Uint8Array, W: number, H: number, c: Candidate): number {
  let fg = 0;
  let tot = 0;
  const r = Math.ceil(c.fp.a * 1.6) + 1;
  for (let dv = -r; dv <= r; dv++) {
    for (let du = -r; du <= r; du++) {
      const q = toNormalized(c.fp, du, dv);
      const d = Math.hypot(q.q1, q.q2) / c.fp.b;
      if (d < 1.2 || d > 1.6) continue;
      const u = Math.round(c.u + du);
      const v = Math.round(c.v + dv);
      if (u < 0 || v < 0 || u >= W || v >= H) continue;
      tot++;
      if (bd[v * W + u]) fg++;
    }
  }
  return tot > 0 ? fg / tot : 0;
}

function markOccluder(
  occ: Uint8Array,
  lab: Int32Array,
  id: number,
  comp: Component,
  balls: readonly Candidate[],
  geo: DetectGeometry,
  dil: number,
): void {
  const W = geo.width;
  const H = geo.height;
  const pts: number[] = [];
  for (let v = comp.y; v < comp.y + comp.h; v++) {
    for (let u = comp.x; u < comp.x + comp.w; u++) {
      if (lab[v * W + u] !== id) continue;
      if (balls.some((b) => insideEllipse(b.fp, u - b.u, v - b.v, 1.1))) continue;
      pts.push(u, v);
    }
  }
  // Dilate by `dil` px with a square-stamped disc (sub-sampled: occluder outlines are coarse).
  const r = Math.ceil(dil);
  const r2 = dil * dil;
  for (let k = 0; k < pts.length; k += 2) {
    const u = pts[k] as number;
    const v = pts[k + 1] as number;
    if ((u + v) % 2 !== 0 && k > 0) continue;
    for (let dv = -r; dv <= r; dv++) {
      const vv = v + dv;
      if (vv < 0 || vv >= H) continue;
      for (let du = -r; du <= r; du++) {
        if (du * du + dv * dv > r2) continue;
        const uu = u + du;
        if (uu >= 0 && uu < W) occ[vv * W + uu] = 1;
      }
    }
  }
}

interface ComponentResult {
  readonly accepted: Candidate[];
  readonly residual: number;
}

function analyzeComponent(
  inp: BlobInputs,
  comp: Component,
  fp0: Footprint,
  A1: number,
  edge: boolean,
  lab: Int32Array,
  minSep: number,
): ComponentResult {
  const { cv, geo, img } = inp;
  const W = geo.width;
  const H = geo.height;
  const pad = Math.ceil(fp0.a) + 3;
  const x0 = Math.max(0, comp.x - pad);
  const y0 = Math.max(0, comp.y - pad);
  const x1 = Math.min(W, comp.x + comp.w + pad);
  const y1 = Math.min(H, comp.y + comp.h + pad);
  const rw = x1 - x0;
  const rh = y1 - y0;
  const compF = new Float32Array(rw * rh);
  const availF = new Float32Array(rw * rh);
  for (let v = 0; v < rh; v++) {
    for (let u = 0; u < rw; u++) {
      const i = (v + y0) * W + u + x0;
      if (lab[i] === comp.id) compF[v * rw + u] = 1;
      if (geo.mask[i]) availF[v * rw + u] = 1;
    }
  }
  const kern = ellipseKernel(cv, fp0);
  const compM = cv.matFromArray(rh, rw, cv.CV_32FC1, compF);
  const covM = new cv.Mat();
  const availM = edge ? cv.matFromArray(rh, rw, cv.CV_32FC1, availF) : null;
  const availC = edge ? new cv.Mat() : null;
  const anchor = new cv.Point(-1, -1);
  let cov: Float32Array;
  let avail: Float32Array | null = null;
  try {
    cv.filter2D(compM, covM, cv.CV_32F, kern.mat, anchor, 0, cv.BORDER_CONSTANT);
    cov = covM.data32F.slice(0, rw * rh);
    if (availM && availC) {
      cv.filter2D(availM, availC, cv.CV_32F, kern.mat, anchor, 0, cv.BORDER_CONSTANT);
      avail = availC.data32F.slice(0, rw * rh);
    }
  } finally {
    kern.mat.delete();
    compM.delete();
    covM.delete();
    availM?.delete();
    availC?.delete();
  }
  // Coverage relative to the part of the footprint inside the detection mask.
  if (avail) {
    for (let k = 0; k < rw * rh; k++) {
      const a = avail[k] as number;
      cov[k] = a > 0.45 ? (cov[k] as number) / a : 0;
    }
  }
  // Local maxima of the coverage map.
  const props: Proposal[] = [];
  for (let v = 1; v < rh - 1; v++) {
    for (let u = 1; u < rw - 1; u++) {
      const c = cov[v * rw + u] as number;
      if (c < 0.6) continue;
      let isMax = true;
      for (let dv = -1; dv <= 1 && isMax; dv++) {
        for (let du = -1; du <= 1; du++) {
          if ((du || dv) && (cov[(v + dv) * rw + u + du] as number) > c) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) props.push({ u: u + x0, v: v + y0, cov: c, hough: false });
    }
  }
  const kEst = comp.area / A1;
  if (kEst > 1.6) props.push(...houghProposals(inp, x0, y0, rw, rh, fp0, cov));
  // Plateaus give runs of equal maxima: prefer Hough-backed ones, then higher coverage.
  props.sort((p, q) => q.cov + (q.hough ? 0.04 : 0) - (p.cov + (p.hough ? 0.04 : 0)));
  const claimed = new Uint8Array(rw * rh);
  const accepted: Candidate[] = [];
  let tried = 0;
  for (const p of props) {
    if (accepted.length >= Math.max(1, Math.round(kEst * 1.5) + 1)) break;
    if (accepted.some((a) => Math.hypot(a.u - p.u, a.v - p.v) < minSep)) continue;
    if (tried++ > 60) break;
    const fp = footprintAt(geo, inp.grid, p.u, p.v);
    // Refine with radial edges (two passes from the improving centre).
    let cu = p.u;
    let cv2 = p.v;
    let support = 0;
    let ratio = 1;
    for (let pass = 0; pass < 3; pass++) {
      const pts = radialEdges(img, cu, cv2, fp);
      const fit = robustCircle(pts, fp.b);
      if (!fit) {
        support = 0;
        break;
      }
      const d = fromNormalized(fp, fit.cx, fit.cy);
      if (Math.hypot(fit.cx, fit.cy) > 0.8 * fp.b) {
        support = 0;
        break;
      }
      cu += d.du;
      cv2 += d.dv;
      support = fit.inliers / pts.rays;
      ratio = fit.r / fp.b;
    }
    if (support < 0.25 && !p.hough) continue;
    if (support < 0.25) {
      cu = p.u;
      cv2 = p.v;
      ratio = 1;
    }
    if (accepted.some((a) => Math.hypot(a.u - cu, a.v - cv2) < minSep)) continue;
    // Coverage and marginal gain at the refined centre.
    let inE = 0;
    let fgIn = 0;
    let gain = 0;
    const r = Math.ceil(fp.a) + 1;
    for (let dv = -r; dv <= r; dv++) {
      for (let du = -r; du <= r; du++) {
        if (!insideEllipse(fp, du, dv)) continue;
        const uu = Math.round(cu) + du - x0;
        const vv = Math.round(cv2) + dv - y0;
        if (uu < 0 || vv < 0 || uu >= rw || vv >= rh) {
          inE++;
          continue;
        }
        const k = vv * rw + uu;
        if (!availF[k]) continue;
        inE++;
        if (compF[k]) {
          fgIn++;
          if (!claimed[k]) gain++;
        }
      }
    }
    const coverage = inE > 0 ? fgIn / inE : 0;
    if (coverage < 0.75 || gain < 0.3 * A1 * (inE / Math.max(1, Math.PI * fp.a * fp.b))) continue;
    if (ratio < 0.85 || ratio > 1.15) continue;
    for (let dv = -r; dv <= r; dv++) {
      for (let du = -r; du <= r; du++) {
        if (!insideEllipse(fp, du, dv, 1.05)) continue;
        const uu = Math.round(cu) + du - x0;
        const vv = Math.round(cv2) + dv - y0;
        if (uu >= 0 && vv >= 0 && uu < rw && vv < rh) claimed[vv * rw + uu] = 1;
      }
    }
    accepted.push({ u: cu, v: cv2, fp, coverage, edgeSupport: support, radiusRatio: ratio, inOccluder: false });
  }
  let residual = 0;
  for (let k = 0; k < rw * rh; k++) if (compF[k] && !claimed[k]) residual++;
  return { accepted, residual };
}

/** HoughCircles on the footprint-normalised grey ROI (circle radius ≈ b). */
function houghProposals(
  inp: BlobInputs,
  x0: number,
  y0: number,
  rw: number,
  rh: number,
  fp: Footprint,
  cov: Float32Array,
): Proposal[] {
  const { cv } = inp;
  const grey = inp.grey();
  const roi = grey.roi(new cv.Rect(x0, y0, rw, rh));
  const warped = new cv.Mat();
  const circles = new cv.Mat();
  const out: Proposal[] = [];
  // A = R(φ) diag(b/a, 1) R(−φ) about the ROI centre; output keeps the ROI size.
  const c = Math.cos(fp.angle);
  const s = Math.sin(fp.angle);
  const k = fp.b / fp.a;
  const a11 = c * c * k + s * s;
  const a12 = c * s * (k - 1);
  const a22 = s * s * k + c * c;
  const mx = rw / 2;
  const my = rh / 2;
  const M = cv.matFromArray(2, 3, cv.CV_32FC1, [a11, a12, mx - a11 * mx - a12 * my, a12, a22, my - a12 * mx - a22 * my]);
  try {
    cv.warpAffine(roi, warped, M, new cv.Size(rw, rh), cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar(0));
    const alt = cv.HOUGH_GRADIENT_ALT;
    if (alt !== undefined) {
      cv.HoughCircles(warped, circles, alt, 1.5, 1.5 * fp.b, 150, 0.5, Math.round(0.8 * fp.b), Math.round(1.2 * fp.b) + 1);
    } else {
      cv.HoughCircles(warped, circles, cv.HOUGH_GRADIENT, 1.5, 1.5 * fp.b, 100, 12, Math.round(0.8 * fp.b), Math.round(1.2 * fp.b) + 1);
    }
    const d = circles.data32F;
    const det = a11 * a22 - a12 * a12;
    for (let i = 0; i < circles.cols; i++) {
      const nx = (d[i * 3] as number) - mx;
      const ny = (d[i * 3 + 1] as number) - my;
      // Back through A⁻¹.
      const u = (a22 * nx - a12 * ny) / det + mx;
      const v = (-a12 * nx + a11 * ny) / det + my;
      const ui = Math.round(u);
      const vi = Math.round(v);
      if (ui < 0 || vi < 0 || ui >= rw || vi >= rh) continue;
      const cc = cov[vi * rw + ui] as number;
      if (cc < 0.75) continue;
      out.push({ u: u + x0, v: v + y0, cov: cc, hough: true });
    }
  } finally {
    roi.delete();
    warped.delete();
    circles.delete();
    M.delete();
  }
  return out;
}
