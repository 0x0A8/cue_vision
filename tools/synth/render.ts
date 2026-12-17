/**
 * Pure-TS ray tracer for synthetic phone-camera frames of a pool table (docs/SPEC.md §14).
 *
 * Every pixel is a real camera ray through the shared camera model (including radial
 * distortion), intersected with 3D geometry: cloth, cushions, rails, pockets, marker cards,
 * textured balls and optional occluders. Lighting: 1-3 disc lamps with analytic soft shadows
 * (spherical-cap overlap), ball ambient occlusion on the cloth, glossy ball highlights.
 * Edge pixels (material changes) are supersampled on a stratified grid.
 */
import { ballKind, type BallId } from '../../src/engine/types.ts';
import { computeDiamonds } from '../../src/engine/table/diamonds.ts';
import { computePockets } from '../../src/engine/table/pockets.ts';
import {
  MARKER_CARD_WIDTH_MM,
  MARKER_CENTRE_FROM_TIP_MM,
  MARKER_SIZE_MM,
  MARKER_TIP_MM,
  markerCentre,
  markerCorners3D,
  markerUp0,
  rotateQuarter,
  type MarkerId,
} from '../../src/engine/table/markers.ts';
import {
  cameraCentre,
  maxUndistortedRadius,
  project,
  tiltFromVertical,
  v3,
  type Intrinsics,
  type Pixel,
  type Pose,
  type Vec3,
} from '../../src/vision/rectify/cameraModel.ts';
import { arucoCellWhite } from './aruco.ts';
import { numberInk } from './font.ts';
import { applyPost } from './post.ts';
import { hash2, valueNoise } from './rng.ts';
import { hexToLinear, type ClothColor, type Occluder, type Rgb, type SynthScene } from './scene.ts';

export interface RenderOptions {
  /** Edge supersampling grid (n × n samples per edge pixel). 1 disables. Default 4. */
  readonly supersample?: number;
  /** Skip post-processing (noise, blur, gamma still applied as plain 2.2 encode). */
  readonly clean?: boolean;
  /** Supersample every pixel (reference renders; slow). */
  readonly fullSupersample?: boolean;
  /** Keep the linear-light render so `repost` can make more noisy frames cheaply. */
  readonly keepLinear?: boolean;
}

export interface BallTruth {
  readonly id: BallId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Projected ball centre (may lie outside the image). */
  readonly pixel: Pixel | null;
  /** Approximate projected radius in pixels. */
  readonly radiusPx: number;
  /** Fraction of the ball's silhouette pixels where the ball is the first hit. */
  readonly visibleFraction: number;
  readonly inFrame: boolean;
  /** inFrame && visibleFraction ≥ 0.5. */
  readonly visible: boolean;
  /** What hides most of the hidden part, when visibleFraction < 0.98. */
  readonly occludedBy: 'ball' | 'cue' | 'hand' | 'cushion' | null;
}

export interface MarkerTruth {
  readonly id: number;
  readonly slot: MarkerId;
  readonly k: number;
  /** Black-square corners in OpenCV order (TL, TR, BR, BL of the printed marker). */
  readonly corners: readonly (Pixel | null)[];
  readonly visibleFraction: number;
  readonly visible: boolean;
}

export interface SynthTruth {
  readonly seed: number | null;
  readonly kind: SynthScene['kind'];
  readonly width: number;
  readonly height: number;
  readonly table: {
    readonly size: string;
    readonly length: number;
    readonly width: number;
    readonly ballRadius: number;
    readonly noseHeight: number;
    readonly railTopHeight: number;
  };
  readonly cloth: ClothColor;
  readonly intrinsics: Intrinsics;
  readonly pose: Pose;
  readonly cameraCentre: Vec3;
  readonly tiltDeg: number;
  readonly balls: readonly BallTruth[];
  readonly markers: readonly MarkerTruth[];
  readonly occluders: readonly Occluder['kind'][];
}

export interface SynthFrame {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly truth: SynthTruth;
  readonly renderMs: number;
  /** Linear-light RGB render before post-processing (only with `keepLinear`). */
  readonly linear?: Float32Array;
}

/**
 * Another camera frame of the same static scene: same render, new sensor noise (and JPEG
 * quantisation) drawn with `noiseSeed`. Needs a frame rendered with `keepLinear`.
 */
export function repost(scene: SynthScene, frame: SynthFrame, noiseSeed: number): SynthFrame {
  if (!frame.linear) throw new Error('repost needs a frame rendered with keepLinear');
  const rgba = applyPost(frame.linear, frame.width, frame.height, scene.post, scene.camera.K, false, noiseSeed);
  return { ...frame, rgba };
}

// Material ids (for edge detection and truth bookkeeping).
const M_FOLD = -1;
const M_FLOOR = 0;
const M_CLOTH = 1;
const M_CUSHION = 2;
const M_NOSE = 3;
const M_RAIL = 4;
const M_OUTER = 5;
const M_POCKET = 6;
const M_DIAMOND = 7;
const M_CARD = 20; // + slot * 8 + sub (0 paper, 1 black, 2 white cell, 3 label ink)
const M_BALL = 100; // + index * 8 + sub (0 base, 1 white, 2 ink)
const M_CUE = 300;
const M_HAND = 301;

const BALL_COLORS: readonly Rgb[] = [
  hexToLinear(0xf2f0e6), // 0 cue
  hexToLinear(0xf5c400), // 1 yellow
  hexToLinear(0x1b4aa0), // 2 blue
  hexToLinear(0xd01e26), // 3 red
  hexToLinear(0x5a2d85), // 4 purple
  hexToLinear(0xf26a1b), // 5 orange
  hexToLinear(0x0b7a3e), // 6 green
  hexToLinear(0x7c1c22), // 7 maroon
  hexToLinear(0x141414), // 8 black
];
const BALL_WHITE = hexToLinear(0xf2f0e6);
const INK = hexToLinear(0x161616);
const WOOD = hexToLinear(0x5b3519);
const PAPER = 0.8;
const MARKER_BLACK = 0.022;
const FLOOR = 0.025;
/** Number-disc angular radius (1 in disc on a 2 1/4 in ball). */
const DISC_COS = Math.cos((26 * Math.PI) / 180);
const DISC_SIN = Math.sin((26 * Math.PI) / 180);
const STRIPE_HALF = 0.5;
const FLOOR_Z = -760;

export function renderScene(scene: SynthScene, opts: RenderOptions = {}): SynthFrame {
  const t0 = performance.now();
  const { K } = scene.camera;
  const W = K.width;
  const H = K.height;
  const tracer = createTracer(scene);
  const lin = new Float32Array(W * H * 3);
  const mat = new Int32Array(W * H);
  const px = new Float64Array(3);

  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const i = v * W + u;
      mat[i] = tracer.sample(u, v, px, true);
      lin[i * 3] = px[0] as number;
      lin[i * 3 + 1] = px[1] as number;
      lin[i * 3 + 2] = px[2] as number;
    }
  }

  const n = Math.max(1, Math.round(opts.supersample ?? 4));
  if (n > 1) {
    // Edge pixels: any 8-neighbour with a different material. Around cards and balls the mask
    // is dilated by one more pixel, so thin slivers at acute marker corners (invisible to the
    // centre samples) are still integrated.
    const flag = new Uint8Array(W * H);
    for (let v = 0; v < H; v++) {
      for (let u = 0; u < W; u++) {
        const i = v * W + u;
        const m = mat[i] as number;
        let edge = false;
        let fine = m >= M_CARD;
        for (let dy = -1; dy <= 1 && !edge; dy++) {
          const vv = v + dy;
          if (vv < 0 || vv >= H) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const uu = u + dx;
            if (uu < 0 || uu >= W) continue;
            const mm = mat[vv * W + uu] as number;
            if (mm !== m) {
              edge = true;
              if (mm >= M_CARD) fine = true;
              break;
            }
          }
        }
        if (edge) flag[i] = fine ? 2 : 1;
        if (opts.fullSupersample === true) flag[i] = 2;
      }
    }
    for (let v = 1; v < H - 1; v++) {
      for (let u = 1; u < W - 1; u++) {
        const i = v * W + u;
        if (flag[i] !== 0) continue;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (flag[i + dy * W + dx] === 2) flag[i] = 3;
          }
        }
      }
    }
    for (let i = 0; i < W * H; i++) {
      const f = flag[i] as number;
      if (f === 0) continue;
      const u = i % W;
      const v = (i - u) / W;
      const g = f >= 2 ? n : Math.max(2, n - 1);
      let r = 0;
      let gg = 0;
      let b = 0;
      for (let sy = 0; sy < g; sy++) {
        for (let sx = 0; sx < g; sx++) {
          tracer.sample(u + (sx + 0.5) / g - 0.5, v + (sy + 0.5) / g - 0.5, px, false);
          r += px[0] as number;
          gg += px[1] as number;
          b += px[2] as number;
        }
      }
      const inv = 1 / (g * g);
      lin[i * 3] = r * inv;
      lin[i * 3 + 1] = gg * inv;
      lin[i * 3 + 2] = b * inv;
    }
  }

  const rgba = applyPost(lin, W, H, scene.post, K, opts.clean === true, scene.seed ?? 0);
  const truth = buildTruth(scene, tracer.stats, mat);
  return {
    width: W,
    height: H,
    rgba,
    truth,
    renderMs: performance.now() - t0,
    ...(opts.keepLinear === true ? { linear: lin } : {}),
  };
}

interface TraceStats {
  /** Per ball: samples where the ray intersects the ball at all. */
  readonly anyHit: Int32Array;
  /** Per ball: samples where the ball is the first hit. */
  readonly firstHit: Int32Array;
  /** Per ball × 4 categories (ball, cue, hand, cushion): what was hit first instead. */
  readonly hiddenBy: Int32Array;
}

export interface Tracer {
  sample(u: number, v: number, out: Float64Array, stats: boolean): number;
  readonly stats: TraceStats;
}

/** Ray tracer for one scene; `sample(u, v)` traces the pixel centre at integer (u, v). */
export function createTracer(scene: SynthScene): Tracer {
  const { K, pose } = scene.camera;
  const W = K.width;
  const H = K.height;
  const table = scene.table;
  const hx = table.length / 2;
  const hy = table.width / 2;
  const cw = scene.cushionWidth;
  const rw = scene.railWidth;
  const hn = table.cushion.noseHeight;
  const hm = scene.layout.railTopHeight;
  const R = table.ballRadius;
  const Rm = pose.R;
  const C = cameraCentre(pose);
  const ox = C.x;
  const oy = C.y;
  const oz = C.z;
  const { fx, fy, cx, cy, k1, k2 } = K;
  const rmax = maxUndistortedRadius(k1, k2);
  const fmax = Number.isFinite(rmax) ? rmax * (1 + k1 * rmax * rmax + k2 * rmax ** 4) : Infinity;
  const clothRgb = scene.cloth.rgb;
  const texAmp = scene.cloth.texture;
  const texSeed = (scene.seed ?? 1) * 7919;

  // --- Balls ------------------------------------------------------------------------------
  const nb = scene.balls.length;
  const bx = new Float64Array(nb);
  const by = new Float64Array(nb);
  const bz = new Float64Array(nb);
  const bRot = new Float64Array(nb * 9);
  const bId = new Int32Array(nb);
  scene.balls.forEach((b, i) => {
    bx[i] = b.x;
    by[i] = b.y;
    bz[i] = R;
    bId[i] = b.id;
    for (let j = 0; j < 9; j++) bRot[i * 9 + j] = b.orientation[j] as number;
  });

  // --- Occluders ----------------------------------------------------------------------------
  const cues = scene.occluders.filter((o) => o.kind === 'cue');
  const hands = scene.occluders.filter((o) => o.kind === 'hand');

  // --- Shadow casters (balls + cue chain + hand proxy) -------------------------------------
  const casters: { x: number; y: number; z: number; r: number; group: number }[] = [];
  for (let i = 0; i < nb; i++) casters.push({ x: bx[i] as number, y: by[i] as number, z: R, r: R, group: i });
  let group = nb;
  for (const c of cues) {
    const len = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z);
    const steps = Math.ceil(len / (c.radius * 1.2));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      casters.push({
        x: c.a.x + (c.b.x - c.a.x) * f,
        y: c.a.y + (c.b.y - c.a.y) * f,
        z: c.a.z + (c.b.z - c.a.z) * f,
        r: c.radius,
        group,
      });
    }
    group++;
  }
  for (const h of hands) {
    casters.push({ ...h.centre, r: Math.cbrt(h.radii.x * h.radii.y * h.radii.z), group: group++ });
  }
  const ncast = casters.length;
  const cX = Float64Array.from(casters, (c) => c.x);
  const cY = Float64Array.from(casters, (c) => c.y);
  const cZ = Float64Array.from(casters, (c) => c.z);
  const cR = Float64Array.from(casters, (c) => c.r);
  const cG = Int32Array.from(casters, (c) => c.group);
  // Caster index → ball index (or -1) for self-exclusion.
  const casterBall = Int32Array.from(casters, (c) => (c.group < nb ? c.group : -1));

  // Spatial grid over the table (outer box) listing casters per light, and balls for AO.
  const gx0 = -hx - rw;
  const gy0 = -hy - rw;
  const cell = 40;
  const gnx = Math.ceil((2 * (hx + rw)) / cell);
  const gny = Math.ceil((2 * (hy + rw)) / cell);
  const buildGrid = (boxes: { i: number; x0: number; y0: number; x1: number; y1: number }[]) => {
    const lists: number[][] = Array.from({ length: gnx * gny }, () => []);
    for (const b of boxes) {
      const i0 = Math.max(0, Math.floor((b.x0 - gx0) / cell));
      const i1 = Math.min(gnx - 1, Math.floor((b.x1 - gx0) / cell));
      const j0 = Math.max(0, Math.floor((b.y0 - gy0) / cell));
      const j1 = Math.min(gny - 1, Math.floor((b.y1 - gy0) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) lists[j * gnx + i]?.push(b.i);
    }
    const start = new Int32Array(gnx * gny + 1);
    let total = 0;
    lists.forEach((l, k) => {
      start[k] = total;
      total += l.length;
    });
    start[gnx * gny] = total;
    const items = new Int32Array(total);
    let p = 0;
    for (const l of lists) for (const it of l) items[p++] = it;
    return { start, items };
  };

  const lights = scene.lights;
  const nl = lights.length;
  const lX = Float64Array.from(lights, (l) => l.centre.x);
  const lY = Float64Array.from(lights, (l) => l.centre.y);
  const lZ = Float64Array.from(lights, (l) => l.centre.z);
  const lA = Float64Array.from(lights, (l) => l.radius);
  const lI = Float64Array.from(lights, (l) => l.intensity * 1e6); // irradiance × mm²
  const lCr = Float64Array.from(lights, (l) => l.color[0]);
  const lCg = Float64Array.from(lights, (l) => l.color[1]);
  const lCb = Float64Array.from(lights, (l) => l.color[2]);
  const shadowGrids = lights.map((l) => {
    const boxes: { i: number; x0: number; y0: number; x1: number; y1: number }[] = [];
    for (let i = 0; i < ncast; i++) {
      const z = cZ[i] as number;
      const r = cR[i] as number;
      if (z + r >= l.centre.z - 1) continue;
      const f = (z + r) / (l.centre.z - z - r);
      const sx = (cX[i] as number) + ((cX[i] as number) - l.centre.x) * f;
      const sy = (cY[i] as number) + ((cY[i] as number) - l.centre.y) * f;
      const m = (r + l.radius * (z + r) / l.centre.z) * (l.centre.z / (l.centre.z - z - r)) + r + 4;
      boxes.push({
        i,
        x0: Math.min(cX[i] as number, sx) - m,
        x1: Math.max(cX[i] as number, sx) + m,
        y0: Math.min(cY[i] as number, sy) - m,
        y1: Math.max(cY[i] as number, sy) + m,
      });
    }
    return buildGrid(boxes);
  });
  const aoGrid = buildGrid(
    Array.from({ length: nb }, (_, i) => ({
      i,
      x0: (bx[i] as number) - 5 * R,
      x1: (bx[i] as number) + 5 * R,
      y0: (by[i] as number) - 5 * R,
      y1: (by[i] as number) + 5 * R,
    })),
  );

  // --- Screen tiles for primary-ray culling of balls and occluders --------------------------
  const TILE = 16;
  const tnx = Math.ceil(W / TILE);
  const tny = Math.ceil(H / TILE);
  const objBoxes: { i: number; x0: number; y0: number; x1: number; y1: number }[] = [];
  const projBox = (pts: Vec3[], i: number) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const p of pts) {
      const q = project(K, pose, p);
      if (!q) {
        objBoxes.push({ i, x0: 0, y0: 0, x1: W, y1: H });
        return;
      }
      x0 = Math.min(x0, q.u);
      y0 = Math.min(y0, q.v);
      x1 = Math.max(x1, q.u);
      y1 = Math.max(y1, q.v);
    }
    objBoxes.push({ i, x0: x0 - 3, y0: y0 - 3, x1: x1 + 3, y1: y1 + 3 });
  };
  const spherePts = (x: number, y: number, z: number, r: number): Vec3[] => {
    const pts: Vec3[] = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      pts.push(v3(x + sx * r, y + sy * r, z + sz * r));
    }
    return pts;
  };
  for (let i = 0; i < nb; i++) projBox(spherePts(bx[i] as number, by[i] as number, R, R * 1.02), i);
  cues.forEach((c, j) => {
    const pts: Vec3[] = [];
    for (let s = 0; s <= 24; s++) {
      const f = s / 24;
      pts.push(
        ...spherePts(
          c.a.x + (c.b.x - c.a.x) * f,
          c.a.y + (c.b.y - c.a.y) * f,
          c.a.z + (c.b.z - c.a.z) * f,
          c.radius * 1.05,
        ),
      );
    }
    projBox(pts, nb + j);
  });
  hands.forEach((h, j) => {
    const m = Math.max(h.radii.x, h.radii.y, h.radii.z) * 1.05;
    projBox(spherePts(h.centre.x, h.centre.y, h.centre.z, m), nb + cues.length + j);
  });
  const tileLists: number[][] = Array.from({ length: tnx * tny }, () => []);
  for (const b of objBoxes) {
    const i0 = Math.max(0, Math.floor(b.x0 / TILE));
    const i1 = Math.min(tnx - 1, Math.floor(b.x1 / TILE));
    const j0 = Math.max(0, Math.floor(b.y0 / TILE));
    const j1 = Math.min(tny - 1, Math.floor(b.y1 / TILE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) tileLists[j * tnx + i]?.push(b.i);
  }
  const tileStart = new Int32Array(tnx * tny + 1);
  let tot = 0;
  tileLists.forEach((l, k) => {
    tileStart[k] = tot;
    tot += l.length;
  });
  tileStart[tnx * tny] = tot;
  const tileItems = new Int32Array(tot);
  {
    let p = 0;
    for (const l of tileLists) for (const it of l) tileItems[p++] = it;
  }

  // --- Cards ---------------------------------------------------------------------------------
  const cards = scene.markers.map((m) => {
    const c = markerCentre(table, scene.layout, m.slot);
    const u = rotateQuarter(markerUp0(table, scene.layout, m.slot), m.k);
    return { id: m.id, slot: m.slot, cx: c.x, cy: c.y, ux: u.x, uy: u.y, rx: u.y, ry: -u.x };
  });
  const cardHalf = MARKER_CARD_WIDTH_MM / 2;
  const tipLen = MARKER_CENTRE_FROM_TIP_MM;
  const bandEnd = tipLen - MARKER_TIP_MM;
  const mHalf = MARKER_SIZE_MM / 2;
  const mCell = MARKER_SIZE_MM / 6;

  // --- Pockets (dark holes) -----------------------------------------------------------------
  const holes = computePockets(table).map((p) => {
    const rho = (p.width / 2) * (p.kind === 'corner' ? 1.15 : 1.1);
    const d = Math.sqrt(rho * rho - (p.width / 2) ** 2);
    return { x: p.mouth.x - p.inward.x * d, y: p.mouth.y - p.inward.y * d, r2: rho * rho, r: rho };
  });
  const diamonds = computeDiamonds(table).map((d) => d.position);

  // --- Hit record (module-like scratch) --------------------------------------------------------
  let hMat = 0;
  let hX = 0;
  let hY = 0;
  let hZ = 0;
  let hNx = 0;
  let hNy = 0;
  let hNz = 0;
  let hAux = 0; // ball index / card index / occluder index

  const inHole = (x: number, y: number): boolean => {
    for (const h of holes) {
      const dx = x - h.x;
      const dy = y - h.y;
      if (dx * dx + dy * dy < h.r2) return true;
    }
    return false;
  };

  // Ray state shared by the surface tests below (hoisted to avoid per-sample closures).
  let rdx = 0;
  let rdy = 0;
  let rdz = 0;
  let best = 0;
  let found = false;
  const tryPlaneZ = (z: number, m: number): void => {
    if (rdz >= 0 && oz > z) return;
    const t = (z - oz) / rdz;
    if (!(t > 1e-6 && t < best)) return;
    const x = ox + t * rdx;
    const y = oy + t * rdy;
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    let ok: boolean;
    if (m === M_CLOTH) ok = ax < hx && ay < hy;
    else if (m === M_CUSHION) ok = ax <= hx + cw && ay <= hy + cw && !(ax < hx && ay < hy);
    else if (m === M_RAIL) ok = ax <= hx + rw && ay <= hy + rw && !(ax < hx + cw && ay < hy + cw);
    else ok = !(ax <= hx + rw && ay <= hy + rw);
    if (!ok) return;
    best = t;
    found = true;
    hMat = m;
    hX = x;
    hY = y;
    hZ = z;
    hNx = 0;
    hNy = 0;
    hNz = 1;
  };
  // Vertical face x = X (normal sx along x), valid for z in [z0, z1] and |y| <= ext.
  const tryFaceX = (X: number, sx: number, z0: number, z1: number, ext: number, m: number): void => {
    if (rdx * sx >= 0) return;
    const t = (X - ox) / rdx;
    if (!(t > 1e-6 && t < best)) return;
    const z = oz + t * rdz;
    const y = oy + t * rdy;
    if (z < z0 || z > z1 || Math.abs(y) > ext) return;
    best = t;
    found = true;
    hMat = m;
    hX = X;
    hY = y;
    hZ = z;
    hNx = sx;
    hNy = 0;
    hNz = 0;
  };
  const tryFaceY = (Y: number, sy: number, z0: number, z1: number, ext: number, m: number): void => {
    if (rdy * sy >= 0) return;
    const t = (Y - oy) / rdy;
    if (!(t > 1e-6 && t < best)) return;
    const z = oz + t * rdz;
    const x = ox + t * rdx;
    if (z < z0 || z > z1 || Math.abs(x) > ext) return;
    best = t;
    found = true;
    hMat = m;
    hX = x;
    hY = Y;
    hZ = z;
    hNx = 0;
    hNy = sy;
    hNz = 0;
  };

  /** Nearest table-surface hit closer than tmax. Sets the hit record. */
  const hitTable = (dx: number, dy: number, dz: number, tmax: number): boolean => {
    rdx = dx;
    rdy = dy;
    rdz = dz;
    best = tmax;
    found = false;
    tryPlaneZ(hm, M_RAIL);
    tryPlaneZ(hn, M_CUSHION);
    tryPlaneZ(0, M_CLOTH);
    tryPlaneZ(FLOOR_Z, M_FLOOR);
    // Cushion noses (face into the table).
    tryFaceX(hx, -1, 0, hn, hy, M_NOSE);
    tryFaceX(-hx, 1, 0, hn, hy, M_NOSE);
    tryFaceY(hy, -1, 0, hn, hx, M_NOSE);
    tryFaceY(-hy, 1, 0, hn, hx, M_NOSE);
    // Step between cushion top and rail top.
    if (hm > hn) {
      tryFaceX(hx + cw, -1, hn, hm, hy + cw, M_OUTER);
      tryFaceX(-hx - cw, 1, hn, hm, hy + cw, M_OUTER);
      tryFaceY(hy + cw, -1, hn, hm, hx + cw, M_OUTER);
      tryFaceY(-hy - cw, 1, hn, hm, hx + cw, M_OUTER);
    }
    // Outer rail faces.
    const top = Math.max(hm, hn);
    tryFaceX(hx + rw, 1, FLOOR_Z, top, hy + rw, M_OUTER);
    tryFaceX(-hx - rw, -1, FLOOR_Z, top, hy + rw, M_OUTER);
    tryFaceY(hy + rw, 1, FLOOR_Z, top, hx + rw, M_OUTER);
    tryFaceY(-hy - rw, -1, FLOOR_Z, top, hx + rw, M_OUTER);
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- set by the tryFace* closures
    if (!found) return false;
    if (hMat !== M_FLOOR && hMat !== M_OUTER && inHole(hX, hY)) {
      hMat = M_POCKET;
      return true;
    }
    if (hMat === M_RAIL) {
      // Marker cards lie on the rail top.
      for (let c = 0; c < cards.length; c++) {
        const cd = cards[c];
        if (!cd) continue;
        const px = hX - cd.cx;
        const py = hY - cd.cy;
        if (px * px + py * py > tipLen * tipLen + cardHalf * cardHalf) continue;
        const su = px * cd.ux + py * cd.uy;
        const sr = px * cd.rx + py * cd.ry;
        if (Math.abs(sr) > cardHalf || su < -cardHalf || su > tipLen) continue;
        if (su > bandEnd && Math.abs(sr) > (cardHalf * (tipLen - su)) / MARKER_TIP_MM) continue;
        hAux = c;
        if (Math.abs(su) <= mHalf && Math.abs(sr) <= mHalf) {
          const row = Math.min(5, Math.floor((mHalf - su) / mCell));
          const col = Math.min(5, Math.floor((sr + mHalf) / mCell));
          hMat = M_CARD + cd.slot * 8 + (arucoCellWhite(cd.id, row, col) ? 2 : 1);
        } else if (su > cardHalf + 3 && su < bandEnd - 3 && sr > -cardHalf + 4 && sr < cardHalf - 4) {
          // Label band: a few rows of grey "text".
          const line = Math.floor((su - cardHalf) / 2.2);
          const ink = line % 2 === 0 && hash2(line, Math.floor((sr + 40) / 2.5), cd.id) > 0.35;
          hMat = M_CARD + cd.slot * 8 + (ink ? 3 : 0);
        } else {
          hMat = M_CARD + cd.slot * 8;
        }
        return true;
      }
      for (const d of diamonds) {
        const ddx = hX - d.x;
        const ddy = hY - d.y;
        if (ddx * ddx + ddy * ddy < 36) {
          hMat = M_DIAMOND;
          return true;
        }
      }
    }
    return true;
  };

  /** Nearest ball/occluder hit in the tile list; updates the hit record. */
  const anyHitScratch = new Int32Array(Math.max(1, nb));
  let anyCount = 0;
  const hitObjects = (u: number, v: number, dx: number, dy: number, dz: number, stats: boolean): number => {
    let best = Infinity;
    anyCount = 0;
    const ti = Math.min(tnx - 1, Math.max(0, Math.floor(u / TILE))) + Math.min(tny - 1, Math.max(0, Math.floor(v / TILE))) * tnx;
    const s0 = tileStart[ti] as number;
    const s1 = tileStart[ti + 1] as number;
    for (let s = s0; s < s1; s++) {
      const obj = tileItems[s] as number;
      if (obj < nb) {
        const ocx = ox - (bx[obj] as number);
        const ocy = oy - (by[obj] as number);
        const ocz = oz - (bz[obj] as number);
        const b = ocx * dx + ocy * dy + ocz * dz;
        const c = ocx * ocx + ocy * ocy + ocz * ocz - R * R;
        const disc = b * b - c;
        if (disc < 0) continue;
        const t = -b - Math.sqrt(disc);
        if (t <= 1e-6) continue;
        if (stats) anyHitScratch[anyCount++] = obj;
        if (t < best) {
          best = t;
          hMat = M_BALL + obj * 8;
          hAux = obj;
        }
      } else if (obj < nb + cues.length) {
        const cue = cues[obj - nb];
        if (!cue) continue;
        // Finite open cylinder (iq's formula).
        const bax = cue.b.x - cue.a.x;
        const bay = cue.b.y - cue.a.y;
        const baz = cue.b.z - cue.a.z;
        const ocx = ox - cue.a.x;
        const ocy = oy - cue.a.y;
        const ocz = oz - cue.a.z;
        const baba = bax * bax + bay * bay + baz * baz;
        const bard = bax * dx + bay * dy + baz * dz;
        const baoc = bax * ocx + bay * ocy + baz * ocz;
        const k2c = baba - bard * bard;
        const k1c = baba * (ocx * dx + ocy * dy + ocz * dz) - baoc * bard;
        const k0c = baba * (ocx * ocx + ocy * ocy + ocz * ocz) - baoc * baoc - cue.radius * cue.radius * baba;
        let h = k1c * k1c - k2c * k0c;
        if (h < 0) continue;
        h = Math.sqrt(h);
        const t = (-k1c - h) / k2c;
        const y = baoc + t * bard;
        if (t > 1e-6 && t < best && y > 0 && y < baba) {
          best = t;
          hMat = M_CUE;
          hAux = obj - nb;
          const qx = ocx + t * dx - (bax * y) / baba;
          const qy = ocy + t * dy - (bay * y) / baba;
          const qz = oz + t * dz - cue.a.z - (baz * y) / baba;
          hNx = qx / cue.radius;
          hNy = qy / cue.radius;
          hNz = qz / cue.radius;
        }
      } else {
        const hand = hands[obj - nb - cues.length];
        if (!hand) continue;
        const Rh = hand.R;
        const px = ox - hand.centre.x;
        const py = oy - hand.centre.y;
        const pz = oz - hand.centre.z;
        // Local = Rᵀ · world, scaled by 1/radii.
        const lox = (Rh[0] * px + Rh[3] * py + Rh[6] * pz) / hand.radii.x;
        const loy = (Rh[1] * px + Rh[4] * py + Rh[7] * pz) / hand.radii.y;
        const loz = (Rh[2] * px + Rh[5] * py + Rh[8] * pz) / hand.radii.z;
        const ldx = (Rh[0] * dx + Rh[3] * dy + Rh[6] * dz) / hand.radii.x;
        const ldy = (Rh[1] * dx + Rh[4] * dy + Rh[7] * dz) / hand.radii.y;
        const ldz = (Rh[2] * dx + Rh[5] * dy + Rh[8] * dz) / hand.radii.z;
        const a = ldx * ldx + ldy * ldy + ldz * ldz;
        const b = lox * ldx + loy * ldy + loz * ldz;
        const c = lox * lox + loy * loy + loz * loz - 1;
        const disc = b * b - a * c;
        if (disc < 0) continue;
        const t = (-b - Math.sqrt(disc)) / a;
        if (t > 1e-6 && t < best) {
          best = t;
          hMat = M_HAND;
          hAux = obj - nb - cues.length;
          const qx = (lox + t * ldx) / hand.radii.x;
          const qy = (loy + t * ldy) / hand.radii.y;
          const qz = (loz + t * ldz) / hand.radii.z;
          const nx = Rh[0] * qx + Rh[1] * qy + Rh[2] * qz;
          const ny = Rh[3] * qx + Rh[4] * qy + Rh[5] * qz;
          const nz = Rh[6] * qx + Rh[7] * qy + Rh[8] * qz;
          const nl2 = Math.hypot(nx, ny, nz);
          hNx = nx / nl2;
          hNy = ny / nl2;
          hNz = nz / nl2;
        }
      }
    }
    if (best < Infinity) {
      hX = ox + best * dx;
      hY = oy + best * dy;
      hZ = oz + best * dz;
      if (hMat >= M_BALL && hMat < M_CUE) {
        hNx = (hX - (bx[hAux] as number)) / R;
        hNy = (hY - (by[hAux] as number)) / R;
        hNz = (hZ - (bz[hAux] as number)) / R;
      }
    }
    return best;
  };

  // Overlap fraction of the light disc (angular radius a1) covered by a disc of radius a2 at
  // angular distance d (small-angle planar approximation).
  const overlap = (a1: number, a2: number, d: number): number => {
    if (d >= a1 + a2) return 0;
    if (d <= Math.abs(a1 - a2)) return Math.min(1, (Math.min(a1, a2) / a1) ** 2);
    const c1 = Math.min(1, Math.max(-1, (d * d + a1 * a1 - a2 * a2) / (2 * d * a1)));
    const c2 = Math.min(1, Math.max(-1, (d * d + a2 * a2 - a1 * a1) / (2 * d * a2)));
    const k = (-d + a1 + a2) * (d + a1 - a2) * (d - a1 + a2) * (d + a1 + a2);
    const area = a1 * a1 * Math.acos(c1) + a2 * a2 * Math.acos(c2) - 0.5 * Math.sqrt(Math.max(0, k));
    return Math.min(1, area / (Math.PI * a1 * a1));
  };

  let sR = 0;
  let sG = 0;
  let sB = 0;
  /**
   * Shade the current hit with albedo (ar, ag, ab). ks/glossy: specular strength, selfBall:
   * ball index to exclude from shadows (-1 for none). Writes sR/sG/sB.
   */
  const shade = (ar: number, ag: number, ab: number, ks: number, glossy: boolean, selfBall: number, ao: boolean): void => {
    const px = hX;
    const py = hY;
    const pz = hZ;
    const nx = hNx;
    const ny = hNy;
    const nz = hNz;
    let vx = ox - px;
    let vy = oy - py;
    let vz = oz - pz;
    const vl = Math.hypot(vx, vy, vz);
    vx /= vl;
    vy /= vl;
    vz /= vl;
    const gi = Math.floor((px - gx0) / cell);
    const gj = Math.floor((py - gy0) / cell);
    const inGrid = gi >= 0 && gj >= 0 && gi < gnx && gj < gny;
    const gk = gj * gnx + gi;
    let dr = 0;
    let dg = 0;
    let db = 0;
    let spec: number;
    let sr2 = 0;
    let sg2 = 0;
    let sb2 = 0;
    for (let l = 0; l < nl; l++) {
      let lx = (lX[l] as number) - px;
      let ly = (lY[l] as number) - py;
      let lz = (lZ[l] as number) - pz;
      const d2 = lx * lx + ly * ly + lz * lz;
      const dist = Math.sqrt(d2);
      lx /= dist;
      ly /= dist;
      lz /= dist;
      const ndl = nx * lx + ny * ly + nz * lz;
      const tq = (lA[l] as number) / dist;
      const aL = tq * (1 - (tq * tq) / 3); // atan, small angle
      // Soft terminator for the area light.
      const ndlSoft = ndl > aL ? ndl : ndl < -aL ? 0 : ((ndl + aL) * (ndl + aL)) / (4 * aL);
      if (ndlSoft <= 0) continue;
      const cosL = Math.max(0, lz);
      let vis = 1;
      if (inGrid) {
        const grid = shadowGrids[l];
        if (grid) {
          const g0 = grid.start[gk] as number;
          const g1 = grid.start[gk + 1] as number;
          let lastGroup = -1;
          let groupOcc = 0;
          for (let s = g0; s < g1; s++) {
            const ci = grid.items[s] as number;
            if (casterBall[ci] === selfBall && selfBall >= 0) continue;
            const qx = (cX[ci] as number) - px;
            const qy = (cY[ci] as number) - py;
            const qz = (cZ[ci] as number) - pz;
            const along = qx * lx + qy * ly + qz * lz;
            if (along <= 0 || along > dist) continue;
            const q2 = qx * qx + qy * qy + qz * qz;
            const ql = Math.sqrt(q2);
            const r = cR[ci] as number;
            if (ql <= r) continue;
            const aB = Math.asin(r / ql);
            const cosd = Math.min(1, along / ql);
            const dAng = Math.acos(cosd);
            if (dAng >= aL + aB) continue;
            const occ = overlap(aL, aB, dAng);
            const g = cG[ci] as number;
            if (g === lastGroup) {
              if (occ > groupOcc) {
                vis = (vis / Math.max(1e-6, 1 - groupOcc)) * (1 - occ);
                groupOcc = occ;
              }
            } else {
              vis *= 1 - occ;
              lastGroup = g;
              groupOcc = occ;
            }
          }
        }
      }
      if (vis <= 0) continue;
      const e = ((lI[l] as number) * ndlSoft * cosL * vis) / d2;
      dr += e * (lCr[l] as number);
      dg += e * (lCg[l] as number);
      db += e * (lCb[l] as number);
      if (ks > 0) {
        if (glossy) {
          // Mirror image of the lamp disc.
          const ndv = nx * vx + ny * vy + nz * vz;
          const rx = 2 * ndv * nx - vx;
          const ry = 2 * ndv * ny - vy;
          const rz = 2 * ndv * nz - vz;
          const cg = Math.min(1, Math.max(-1, rx * lx + ry * ly + rz * lz));
          const g = Math.acos(cg) / aL;
          const disc = g < 0.85 ? 1 : g > 1.2 ? 0 : (1.2 - g) / 0.35;
          const lrad = (lI[l] as number) / (Math.PI * (lA[l] as number) ** 2);
          spec = ks * lrad * disc * vis;
          // Broad sheen.
          const hxv = lx + vx;
          const hyv = ly + vy;
          const hzv = lz + vz;
          const hl = Math.hypot(hxv, hyv, hzv);
          const ndh = Math.max(0, (nx * hxv + ny * hyv + nz * hzv) / hl);
          spec += 0.08 * e * ndh ** 40;
        } else {
          const hxv = lx + vx;
          const hyv = ly + vy;
          const hzv = lz + vz;
          const hl = Math.hypot(hxv, hyv, hzv);
          const ndh = Math.max(0, (nx * hxv + ny * hyv + nz * hzv) / hl);
          spec = ks * e * ndh ** 12;
        }
        sr2 += spec * (lCr[l] as number);
        sg2 += spec * (lCg[l] as number);
        sb2 += spec * (lCb[l] as number);
      }
    }
    // Ambient with ball occlusion.
    let occl = 0;
    if (ao && inGrid && scene.ambientOcclusion !== false) {
      const g0 = aoGrid.start[gk] as number;
      const g1 = aoGrid.start[gk + 1] as number;
      for (let s = g0; s < g1; s++) {
        const bi = aoGrid.items[s] as number;
        if (bi === selfBall) continue;
        const qx = (bx[bi] as number) - px;
        const qy = (by[bi] as number) - py;
        const qz = (bz[bi] as number) - pz;
        const q2 = qx * qx + qy * qy + qz * qz;
        const ql = Math.sqrt(q2);
        const cosn = (qx * nx + qy * ny + qz * nz) / ql;
        if (cosn > 0) occl += (cosn * R * R) / q2;
      }
    }
    const amb = scene.ambient * Math.max(0.1, 1 - occl);
    sR = ar * (dr + amb) + sr2;
    sG = ag * (dg + amb) + sg2;
    sB = ab * (db + amb) + sb2;
  };

  const clothTex = (x: number, y: number): number => {
    const low = valueNoise(x / 180, y / 180, texSeed) - 0.5;
    const fine = valueNoise(x / 2.5, y / 2.5, texSeed + 1) - 0.5;
    return 1 + texAmp * (1.4 * low + 0.6 * fine);
  };
  const woodTex = (x: number, y: number, alongX: boolean): number => {
    const a = alongX ? x : y;
    const b = alongX ? y : x;
    const grain = valueNoise(a / 90, b / 3, texSeed + 5);
    return 0.85 + 0.3 * grain;
  };

  const stats: TraceStats = {
    anyHit: new Int32Array(Math.max(1, nb)),
    firstHit: new Int32Array(Math.max(1, nb)),
    hiddenBy: new Int32Array(Math.max(1, nb) * 4),
  };

  const sample = (u: number, v: number, out: Float64Array, collect: boolean): number => {
    // Pixel → undistorted normalised → world ray.
    const xd = (u - cx) / fx;
    const yd = (v - cy) / fy;
    const rd = Math.hypot(xd, yd);
    let xn = xd;
    let yn = yd;
    if (rd > 0 && (k1 !== 0 || k2 !== 0)) {
      if (rd > fmax) {
        out[0] = 0;
        out[1] = 0;
        out[2] = 0;
        return M_FOLD;
      }
      let r = rd;
      for (let it = 0; it < 12; it++) {
        const r2 = r * r;
        const f = r * (1 + k1 * r2 + k2 * r2 * r2) - rd;
        const df = 1 + 3 * k1 * r2 + 5 * k2 * r2 * r2;
        const step = f / df;
        r -= step;
        if (r > rmax) r = rmax;
        if (Math.abs(step) < 1e-12) break;
      }
      xn = (xd * r) / rd;
      yn = (yd * r) / rd;
    }
    let dx = Rm[0] * xn + Rm[3] * yn + Rm[6];
    let dy = Rm[1] * xn + Rm[4] * yn + Rm[7];
    let dz = Rm[2] * xn + Rm[5] * yn + Rm[8];
    const dl = Math.hypot(dx, dy, dz);
    dx /= dl;
    dy /= dl;
    dz /= dl;

    const tObj = hitObjects(u, v, dx, dy, dz, collect);
    const objMat = hMat;
    const objAux = hAux;
    const tableHit = hitTable(dx, dy, dz, tObj);
    if (!tableHit && tObj < Infinity) {
      hMat = objMat;
      hAux = objAux;
    } else if (!tableHit) {
      out[0] = 0.01;
      out[1] = 0.01;
      out[2] = 0.012;
      return M_FLOOR;
    }

    if (collect && anyCount > 0) {
      const winBall = hMat >= M_BALL && hMat < M_CUE ? hAux : -1;
      for (let a = 0; a < anyCount; a++) {
        const bi = anyHitScratch[a] as number;
        stats.anyHit[bi] = (stats.anyHit[bi] as number) + 1;
        if (bi === winBall) stats.firstHit[bi] = (stats.firstHit[bi] as number) + 1;
        else {
          const cat = winBall >= 0 ? 0 : hMat === M_CUE ? 1 : hMat === M_HAND ? 2 : 3;
          stats.hiddenBy[bi * 4 + cat] = (stats.hiddenBy[bi * 4 + cat] as number) + 1;
        }
      }
    }

    const m = hMat;
    if (m >= M_BALL && m < M_CUE) {
      const bi = hAux;
      const id = bId[bi] as number;
      // World normal → ball-local.
      const o = bi * 9;
      const lx = (bRot[o] as number) * hNx + (bRot[o + 3] as number) * hNy + (bRot[o + 6] as number) * hNz;
      const ly = (bRot[o + 1] as number) * hNx + (bRot[o + 4] as number) * hNy + (bRot[o + 7] as number) * hNz;
      const lz = (bRot[o + 2] as number) * hNx + (bRot[o + 5] as number) * hNy + (bRot[o + 8] as number) * hNz;
      const kind = ballKind(id as BallId);
      const base = BALL_COLORS[id <= 8 ? id : id - 8] as Rgb;
      let col: Rgb = base;
      let sub = 0;
      if (kind === 'stripe' && Math.abs(lz) > STRIPE_HALF) {
        col = BALL_WHITE;
        sub = 1;
      }
      if (kind !== 'cue' && Math.abs(lx) > DISC_COS) {
        // Number disc at ±x; digits upright along +z, readable from outside.
        const side = lx > 0 ? 1 : -1;
        const tx = (side * ly) / DISC_SIN;
        const ty = lz / DISC_SIN;
        const ink = numberInk(id, tx * 1.25, ty * 1.25);
        col = ink ? INK : BALL_WHITE;
        sub = ink ? 2 : 1;
      }
      shade(col[0], col[1], col[2], 0.1, true, bi, false);
      out[0] = sR;
      out[1] = sG;
      out[2] = sB;
      return M_BALL + bi * 8 + sub;
    }
    if (m === M_CUE) {
      shade(0.35, 0.22, 0.12, 0.05, false, -1, false);
      out[0] = sR;
      out[1] = sG;
      out[2] = sB;
      return m;
    }
    if (m === M_HAND) {
      shade(0.55, 0.36, 0.27, 0.02, false, -1, false);
      out[0] = sR;
      out[1] = sG;
      out[2] = sB;
      return m;
    }
    let ar: number;
    let ag: number;
    let ab: number;
    let ks = 0;
    let ao = true;
    switch (m >= M_CARD ? M_CARD : m) {
      case M_CLOTH:
      case M_CUSHION:
      case M_NOSE: {
        const t = clothTex(hX + hZ, hY + hZ) * (m === M_CLOTH ? 1 : m === M_CUSHION ? 0.92 : 0.86);
        ar = clothRgb[0] * t;
        ag = clothRgb[1] * t;
        ab = clothRgb[2] * t;
        ks = 0.01;
        break;
      }
      case M_RAIL: {
        const t = woodTex(hX, hY, Math.abs(hY) > hy);
        ar = WOOD[0] * t;
        ag = WOOD[1] * t;
        ab = WOOD[2] * t;
        ks = 0.08;
        break;
      }
      case M_OUTER: {
        const t = woodTex(hX + hZ, hY + hZ, hNx === 0) * 0.75;
        ar = WOOD[0] * t;
        ag = WOOD[1] * t;
        ab = WOOD[2] * t;
        ks = 0.04;
        ao = false;
        break;
      }
      case M_DIAMOND:
        ar = 0.75;
        ag = 0.74;
        ab = 0.7;
        ks = 0.1;
        break;
      case M_POCKET: {
        out[0] = 0.006;
        out[1] = 0.006;
        out[2] = 0.006;
        return m;
      }
      case M_CARD: {
        const sub = (m - M_CARD) % 8;
        const val = sub === 1 ? MARKER_BLACK : sub === 3 ? 0.12 : PAPER;
        ar = val;
        ag = val;
        ab = val * 0.98;
        ks = 0.015;
        break;
      }
      default:
        ar = FLOOR;
        ag = FLOOR;
        ab = FLOOR;
        ao = false;
    }
    shade(ar, ag, ab, ks, false, -1, ao);
    out[0] = sR;
    out[1] = sG;
    out[2] = sB;
    return m;
  };

  return { sample, stats };
}

function buildTruth(scene: SynthScene, stats: TraceStats, mat: Int32Array): SynthTruth {
  const { K, pose } = scene.camera;
  const table = scene.table;
  const R = table.ballRadius;
  const C = cameraCentre(pose);
  const balls: BallTruth[] = scene.balls.map((b, i) => {
    const pixel = project(K, pose, v3(b.x, b.y, R));
    const any = stats.anyHit[i] ?? 0;
    const first = stats.firstHit[i] ?? 0;
    const visibleFraction = any > 0 ? first / any : 0;
    const dist = Math.hypot(b.x - C.x, b.y - C.y, R - C.z);
    const radiusPx = (K.fx * R) / dist;
    const inFrame =
      pixel !== null && pixel.u >= 0 && pixel.v >= 0 && pixel.u <= K.width - 1 && pixel.v <= K.height - 1;
    let occludedBy: BallTruth['occludedBy'] = null;
    if (visibleFraction < 0.98 && any > 0) {
      const cats = ['ball', 'cue', 'hand', 'cushion'] as const;
      let bestCat = 0;
      for (let c = 1; c < 4; c++) {
        if ((stats.hiddenBy[i * 4 + c] ?? 0) > (stats.hiddenBy[i * 4 + bestCat] ?? 0)) bestCat = c;
      }
      occludedBy = cats[bestCat] ?? null;
    }
    return {
      id: b.id,
      x: b.x,
      y: b.y,
      z: R,
      pixel,
      radiusPx,
      visibleFraction,
      inFrame,
      visible: inFrame && visibleFraction >= 0.5,
      occludedBy,
    };
  });
  // Marker visibility: sampled marker pixels vs projected quad area.
  const markerPix = new Int32Array(4);
  for (let i = 0; i < mat.length; i++) {
    const m = mat[i] as number;
    if (m >= M_CARD && m < M_BALL) {
      const sub = (m - M_CARD) % 8;
      if (sub === 1 || sub === 2) {
        const slot = Math.floor((m - M_CARD) / 8);
        markerPix[slot] = (markerPix[slot] ?? 0) + 1;
      }
    }
  }
  const markers: MarkerTruth[] = scene.markers.map((m) => {
    const corners = markerCorners3D(table, scene.layout, m.slot, m.k).map((p) => project(K, pose, p));
    let area = 0;
    let inside = true;
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      if (!a || !b) {
        inside = false;
        continue;
      }
      area += a.u * b.v - b.u * a.v;
      if (a.u < 0 || a.v < 0 || a.u > K.width - 1 || a.v > K.height - 1) inside = false;
    }
    area = Math.abs(area) / 2;
    const visibleFraction = area > 0 ? Math.min(1, (markerPix[m.slot] ?? 0) / area) : 0;
    return {
      id: m.id,
      slot: m.slot,
      k: m.k,
      corners,
      visibleFraction,
      visible: inside && visibleFraction > 0.95,
    };
  });
  return {
    seed: scene.seed,
    kind: scene.kind,
    width: K.width,
    height: K.height,
    table: {
      size: table.size,
      length: table.length,
      width: table.width,
      ballRadius: R,
      noseHeight: table.cushion.noseHeight,
      railTopHeight: scene.layout.railTopHeight,
    },
    cloth: scene.cloth.color,
    intrinsics: K,
    pose,
    cameraCentre: C,
    tiltDeg: (tiltFromVertical(pose) * 180) / Math.PI,
    balls,
    markers,
    occluders: scene.occluders.map((o) => o.kind),
  };
}
