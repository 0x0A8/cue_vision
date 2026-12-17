/**
 * Synthetic scene description and a seeded random scene generator (docs/SPEC.md §14).
 * Units: mm, table frame (origin at the centre of the cloth, +x to the foot, z up).
 */
import { ALL_BALL_IDS, type BallId } from '../../src/engine/types.ts';
import { TABLE_PRESETS, type TableSizeId } from '../../src/engine/table/presets.ts';
import { createTableSpec, type TableSpec } from '../../src/engine/table/spec.ts';
import {
  defaultMarkerLayout,
  type MarkerId,
  type MarkerLayout,
} from '../../src/engine/table/markers.ts';
import {
  intrinsicsFromHfov,
  lookAt,
  mat3Mul,
  mat3MulVec,
  project,
  rodrigues,
  v3,
  v3Add,
  v3Norm,
  v3Scale,
  type Intrinsics,
  type Mat3,
  type Pose,
  type Vec3,
} from '../../src/vision/rectify/cameraModel.ts';
import { mulberry32, type Rng } from './rng.ts';

export type ClothColor = 'green' | 'blue' | 'red' | 'grey';
export type Rgb = readonly [number, number, number];

/** sRGB (0-255) → linear. */
export function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
export function hexToLinear(hex: number): Rgb {
  return [
    srgbToLinear((hex >> 16) & 255),
    srgbToLinear((hex >> 8) & 255),
    srgbToLinear(hex & 255),
  ];
}

export const CLOTH_COLORS: Readonly<Record<ClothColor, Rgb>> = {
  green: hexToLinear(0x1d7a45),
  blue: hexToLinear(0x2563a8),
  red: hexToLinear(0x8e2121),
  grey: hexToLinear(0x6b7075),
};

export interface SynthBall {
  readonly id: BallId;
  readonly x: number;
  readonly y: number;
  /** Ball-local → world rotation. Local +x is the number-disc axis, local z the stripe axis. */
  readonly orientation: Mat3;
}

/** Disc lamp facing down. */
export interface AreaLight {
  readonly centre: Vec3;
  readonly radius: number;
  /** Irradiance at 1 m straight below, in linear albedo units. */
  readonly intensity: number;
  readonly color: Rgb;
}

export type Occluder =
  | { readonly kind: 'cue'; readonly a: Vec3; readonly b: Vec3; readonly radius: number }
  | { readonly kind: 'hand'; readonly centre: Vec3; readonly radii: Vec3; readonly R: Mat3 };

/** A marker card lying on the rail top. `slot` is the layout position it sits on. */
export interface SynthMarker {
  readonly id: number;
  readonly slot: MarkerId;
  /** Quarter turns counter-clockwise (seen from above) from the printed orientation. */
  readonly k: number;
}

export interface PostFx {
  /** Gaussian noise sigma in 8-bit units. */
  readonly noiseSigma: number;
  /** Gaussian blur sigma in pixels (0 = off). */
  readonly blurSigma: number;
  /** Display gamma used for encoding (≈ 2.2). */
  readonly gamma: number;
  readonly whiteBalance: Rgb;
  readonly exposure: number;
  /** 1-100, or null for no JPEG-like quantisation. */
  readonly jpegQuality: number | null;
  /** Corner darkening fraction (0 = none). */
  readonly vignette: number;
}

export interface SynthScene {
  readonly seed: number | null;
  readonly kind: 'overhead' | 'angled' | 'custom';
  readonly table: TableSpec;
  readonly layout: MarkerLayout;
  readonly markers: readonly SynthMarker[];
  readonly cloth: { readonly color: ClothColor; readonly rgb: Rgb; readonly texture: number };
  /** Cushion rubber width from the nose, and full rail width (nose to outer edge). */
  readonly cushionWidth: number;
  readonly railWidth: number;
  readonly balls: readonly SynthBall[];
  readonly lights: readonly AreaLight[];
  readonly ambient: number;
  /** Ball ambient occlusion on the cloth (default true). */
  readonly ambientOcclusion?: boolean;
  readonly camera: { readonly K: Intrinsics; readonly pose: Pose };
  readonly occluders: readonly Occluder[];
  readonly post: PostFx;
}

export interface RandomSceneOptions {
  readonly width?: number;
  readonly height?: number;
  readonly size?: TableSizeId;
  readonly cloth?: ClothColor;
  /** Fixed k1, or 'random' (default: 0 overhead main lens, random otherwise). */
  readonly k1?: number | 'random';
  readonly hfovDeg?: number;
  /** Angled views: range of the camera angle from vertical, degrees (default [35, 65]). */
  readonly fromVerticalDeg?: readonly [number, number];
  /** Number of balls 0-16 (default random 6-16). */
  readonly ballCount?: number;
  /** Probability of adding a cue + hand occluder (default 0). */
  readonly occluderChance?: number;
  /** Override marker placement: markerAtSlot[s] = marker id lying on slot s. */
  readonly markerAtSlot?: readonly [number, number, number, number];
  /** Fixed marker rotations (default random). */
  readonly markerRotations?: readonly [number, number, number, number];
  readonly railTopHeight?: number;
  /** Post-processing overrides. */
  readonly post?: Partial<PostFx>;
}

export const RAIL_WIDTH_MM = 165;
export const CUSHION_WIDTH_MM = 50;

function randomRotation(rng: Rng): Mat3 {
  // Uniform random rotation from a random unit quaternion.
  const u1 = rng.next();
  const u2 = rng.next() * 2 * Math.PI;
  const u3 = rng.next() * 2 * Math.PI;
  const a = Math.sqrt(1 - u1);
  const b = Math.sqrt(u1);
  const qx = a * Math.sin(u2);
  const qy = a * Math.cos(u2);
  const qz = b * Math.sin(u3);
  const qw = b * Math.cos(u3);
  return [
    1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qz * qw), 2 * (qx * qz + qy * qw),
    2 * (qx * qy + qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qx * qw),
    2 * (qx * qz - qy * qw), 2 * (qy * qz + qx * qw), 1 - 2 * (qx * qx + qy * qy),
  ];
}

export function randomBalls(rng: Rng, table: TableSpec, count: number): SynthBall[] {
  const ids = rng.shuffle(ALL_BALL_IDS).slice(0, Math.max(0, Math.min(16, count)));
  const R = table.ballRadius;
  const out: SynthBall[] = [];
  for (const id of ids) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const x = rng.uniform(-table.length / 2 + R + 1, table.length / 2 - R - 1);
      const y = rng.uniform(-table.width / 2 + R + 1, table.width / 2 - R - 1);
      // Allow touching clusters now and then, never overlap.
      if (out.every((b) => Math.hypot(b.x - x, b.y - y) >= 2 * R + 0.5)) {
        out.push({ id, x, y, orientation: randomRotation(rng) });
        break;
      }
    }
  }
  return out;
}

/** Choose the camera distance so the table plus rails fills the frame with a margin. */
function fitDistance(
  K: Intrinsics,
  makePose: (d: number) => Pose,
  table: TableSpec,
  margin: number,
): number {
  const ex = table.length / 2 + RAIL_WIDTH_MM;
  const ey = table.width / 2 + RAIL_WIDTH_MM;
  const pts = [v3(ex, ey, 38), v3(-ex, ey, 38), v3(ex, -ey, 38), v3(-ex, -ey, 38)];
  for (let i = 0; i <= 8; i++) {
    pts.push(v3(-ex + (2 * ex * i) / 8, ey, 38), v3(-ex + (2 * ex * i) / 8, -ey, 38));
  }
  const fits = (d: number): boolean => {
    const pose = makePose(d);
    return pts.every((p) => {
      const q = project(K, pose, p);
      return (
        q !== null &&
        q.u >= margin * K.width &&
        q.u <= (1 - margin) * K.width &&
        q.v >= margin * K.height &&
        q.v <= (1 - margin) * K.height
      );
    });
  };
  let lo = 500;
  let hi = 20000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

/** Seeded random scene: 'overhead' (tilt ≤ 5°) or 'angled' (35-65° from vertical, end rail). */
export function randomScene(
  seed: number,
  kind: 'overhead' | 'angled',
  opts: RandomSceneOptions = {},
): SynthScene {
  const rng = mulberry32(seed);
  const width = opts.width ?? 1280;
  const height = opts.height ?? 720;
  const size = opts.size ?? rng.pick<TableSizeId>(['7ft', '8ft', '9ft']);
  const dims = TABLE_PRESETS[size];
  const table = createTableSpec(size, { length: dims.length, width: dims.width });
  const layout = defaultMarkerLayout(opts.railTopHeight ?? 38);
  const clothColor = opts.cloth ?? rng.pick<ClothColor>(['green', 'blue', 'red', 'grey']);

  const hfov = opts.hfovDeg ?? (kind === 'overhead' ? rng.uniform(62, 84) : rng.uniform(58, 75));
  let k1: number;
  if (opts.k1 === undefined) k1 = kind === 'overhead' ? 0 : rng.uniform(-0.06, 0.02);
  else if (opts.k1 === 'random') k1 = rng.uniform(-0.09, 0.03);
  else k1 = opts.k1;
  const K0 = intrinsicsFromHfov(width, height, hfov);
  const K: Intrinsics = { ...K0, k1 };

  let pose: Pose;
  if (kind === 'overhead') {
    const tilt = (rng.uniform(0, 5) * Math.PI) / 180;
    const tiltDir = rng.uniform(0, 2 * Math.PI);
    const yaw = (rng.uniform(-3, 3) * Math.PI) / 180 + (rng.chance(0.5) ? Math.PI : 0);
    const off = v3(rng.uniform(-60, 60), rng.uniform(-40, 40), 0);
    // Camera looking straight down with image x along +x (or -x), tilted, aimed near the centre.
    const base = lookAt(v3(0, 0, 1), v3(0, 0, 0), v3(-Math.sin(yaw), Math.cos(yaw), 0));
    const tiltR = rodrigues(v3Scale(v3(Math.cos(tiltDir), Math.sin(tiltDir), 0), tilt));
    const R = mat3Mul(base.R, tiltR);
    const axis = v3(R[6], R[7], R[8]);
    const make = (d: number): Pose => {
      const C = v3Add(off, v3Scale(axis, -d));
      return { R, t: v3Scale(mat3MulVec(R, C), -1) };
    };
    pose = make(fitDistance(K, make, table, rng.uniform(0.02, 0.07)));
  } else {
    const [fvMin, fvMax] = opts.fromVerticalDeg ?? [35, 65];
    const fromVertical = (rng.uniform(fvMin, fvMax) * Math.PI) / 180;
    const end = rng.chance(0.5) ? -1 : 1;
    const side = (rng.uniform(-8, 8) * Math.PI) / 180;
    const target = v3(-end * rng.uniform(0.0, 0.12) * table.length, rng.uniform(-40, 40), 0);
    const dirToCam = v3Norm(
      v3(end * Math.sin(fromVertical) * Math.cos(side), Math.sin(fromVertical) * Math.sin(side), Math.cos(fromVertical)),
    );
    const roll = (rng.uniform(-3, 3) * Math.PI) / 180;
    const make = (d: number): Pose => {
      const eye = v3Add(target, v3Scale(dirToCam, d));
      const base = lookAt(eye, target, v3(0, 0, 1));
      const rollR = rodrigues(v3(0, 0, roll));
      const R = mat3Mul(rollR, base.R);
      return { R, t: v3Scale(mat3MulVec(R, eye), -1) };
    };
    pose = make(fitDistance(K, make, table, rng.uniform(0.02, 0.06)));
  }

  const slots: readonly MarkerId[] = [0, 1, 2, 3];
  const markers: SynthMarker[] = slots.map((slot) => ({
    id: opts.markerAtSlot?.[slot] ?? slot,
    slot,
    k: opts.markerRotations?.[slot] ?? rng.int(0, 3),
  }));

  const ballCount = opts.ballCount ?? rng.int(6, 16);
  const balls = randomBalls(rng, table, ballCount);

  const nLights = rng.int(1, 3);
  const lightZ = rng.uniform(900, 1250);
  const lights: AreaLight[] = [];
  for (let i = 0; i < nLights; i++) {
    const x = nLights === 1 ? 0 : ((i / (nLights - 1)) - 0.5) * table.length * rng.uniform(0.45, 0.7);
    const warm = rng.uniform(0, 0.12);
    lights.push({
      centre: v3(x + rng.uniform(-80, 80), rng.uniform(-60, 60), lightZ),
      radius: rng.uniform(120, 260),
      intensity: rng.uniform(1.1, 1.6) / Math.sqrt(nLights),
      color: [1, 1 - warm * 0.4, 1 - warm],
    });
  }

  const occluders: Occluder[] = [];
  if (balls.length > 0 && rng.chance(opts.occluderChance ?? 0)) {
    occluders.push(...randomCueAndHand(rng, table, balls[0] as SynthBall));
  }

  const post: PostFx = {
    noiseSigma: rng.uniform(0.8, 3),
    blurSigma: rng.uniform(0, 0.7),
    gamma: rng.uniform(2.0, 2.4),
    whiteBalance: [rng.uniform(0.92, 1.08), 1, rng.uniform(0.9, 1.1)],
    exposure: rng.uniform(0.85, 1.15),
    jpegQuality: rng.chance(0.5) ? rng.int(75, 95) : null,
    vignette: rng.uniform(0, 0.25),
    ...opts.post,
  };

  return {
    seed,
    kind,
    table,
    layout,
    markers,
    cloth: { color: clothColor, rgb: CLOTH_COLORS[clothColor], texture: rng.uniform(0.02, 0.05) },
    cushionWidth: CUSHION_WIDTH_MM,
    railWidth: RAIL_WIDTH_MM,
    balls,
    lights,
    ambient: rng.uniform(0.12, 0.25),
    camera: { K, pose },
    occluders,
    post,
  };
}

/** A cue stick aimed at `target` from outside the table, plus a bridge hand on the cloth. */
export function randomCueAndHand(rng: Rng, table: TableSpec, target: SynthBall): Occluder[] {
  const R = table.ballRadius;
  const ang = rng.uniform(0, 2 * Math.PI);
  const dir = v3(Math.cos(ang), Math.sin(ang), 0);
  const tip = v3(target.x - dir.x * (R + 15), target.y - dir.y * (R + 15), R + 5);
  const len = 1450;
  const elev = (rng.uniform(4, 12) * Math.PI) / 180;
  const butt = v3(
    tip.x - dir.x * len * Math.cos(elev),
    tip.y - dir.y * len * Math.cos(elev),
    tip.z + len * Math.sin(elev),
  );
  const bridgeDist = rng.uniform(150, 250);
  const hand = v3(tip.x - dir.x * bridgeDist, tip.y - dir.y * bridgeDist, 30);
  const yawR = rodrigues(v3(0, 0, ang));
  return [
    { kind: 'cue', a: tip, b: butt, radius: 9 },
    { kind: 'hand', centre: hand, radii: v3(70, 50, 28), R: yawR },
  ];
}
