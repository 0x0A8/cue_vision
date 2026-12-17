/**
 * Sphere silhouette on the ball-centre plane (SPEC §6.4). Seen from a camera centre C, a ball's
 * silhouette cone cut by the plane z = R through its centre is an ellipse, elongated away from
 * the camera, whose centre is offset from the true ball centre. Detection measures the ellipse
 * centre in the rectified image and subtracts this offset.
 */
import type { TableSpec } from '../../engine/table/spec.ts';
import type { Vec3 } from './cameraModel.ts';

export interface SilhouetteEllipse {
  /** Ellipse centre minus true ball centre, table mm. */
  readonly dx: number;
  readonly dy: number;
  /** Semi-major / semi-minor axes, mm. */
  readonly a: number;
  readonly b: number;
  /** Major-axis direction in the table plane, radians from +x. */
  readonly angle: number;
}

/**
 * Exact silhouette ellipse of a sphere (centre B, radius r) seen from C, on the plane z = B.z.
 * Cone: ((X−C)·â)² = cos²β |X−C|², â = (B−C)/|B−C|, sin β = r/|B−C|.
 */
export function sphereSilhouette(C: Vec3, B: Vec3, r: number): SilhouetteEllipse {
  const ax0 = B.x - C.x;
  const ay0 = B.y - C.y;
  const az0 = B.z - C.z;
  const D = Math.hypot(ax0, ay0, az0);
  const ax = ax0 / D;
  const ay = ay0 / D;
  const az = az0 / D;
  const c2 = 1 - (r / D) ** 2;
  const zc = B.z - C.z;
  // Conic in w = (x − Cx, y − Cy): A w_x² + Bc w_x w_y + Cc w_y² + Dd w_x + Ee w_y + F = 0.
  const A = ax * ax - c2;
  const Bc = 2 * ax * ay;
  const Cc = ay * ay - c2;
  const Dd = 2 * ax * az * zc;
  const Ee = 2 * ay * az * zc;
  const F = az * az * zc * zc - c2 * zc * zc;
  const det = 4 * A * Cc - Bc * Bc;
  const wx = (-2 * Cc * Dd + Bc * Ee) / det;
  const wy = (Bc * Dd - 2 * A * Ee) / det;
  const Fc = F + (Dd * wx + Ee * wy) / 2;
  // Eigen-decomposition of [[A, Bc/2], [Bc/2, Cc]].
  const tr = A + Cc;
  const diff = Math.sqrt(((A - Cc) / 2) ** 2 + (Bc / 2) ** 2);
  const l1 = tr / 2 + diff;
  const l2 = tr / 2 - diff;
  const s1 = Math.sqrt(Math.max(0, -Fc / l1));
  const s2 = Math.sqrt(Math.max(0, -Fc / l2));
  // Eigenvector of l1: (Bc/2, l1 − A) or (l1 − Cc, Bc/2).
  let ex = Bc / 2;
  let ey = l1 - A;
  if (Math.hypot(ex, ey) < 1e-12) {
    ex = l1 - Cc;
    ey = Bc / 2;
  }
  if (Math.hypot(ex, ey) < 1e-12) {
    ex = 1;
    ey = 0;
  }
  const ang1 = Math.atan2(ey, ex);
  const major = s1 >= s2;
  const a = major ? s1 : s2;
  const b = major ? s2 : s1;
  const angle = major ? ang1 : ang1 + Math.PI / 2;
  return { dx: wx + C.x - B.x, dy: wy + C.y - B.y, a, b, angle };
}

export interface SilhouetteGrid {
  readonly spacing: number;
  readonly x0: number;
  readonly y0: number;
  readonly nx: number;
  readonly ny: number;
  readonly dx: Float32Array;
  readonly dy: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly angle: Float32Array;
}

/** Coarse grid (default 50 mm) of silhouette ellipses over the table plus margin. */
export function buildSilhouetteGrid(C: Vec3, table: TableSpec, spacing = 50, margin = 60): SilhouetteGrid {
  const r = table.ballRadius;
  const x0 = -table.length / 2 - margin;
  const y0 = -table.width / 2 - margin;
  const nx = Math.ceil((table.length + 2 * margin) / spacing) + 1;
  const ny = Math.ceil((table.width + 2 * margin) / spacing) + 1;
  const n = nx * ny;
  const g = {
    spacing,
    x0,
    y0,
    nx,
    ny,
    dx: new Float32Array(n),
    dy: new Float32Array(n),
    a: new Float32Array(n),
    b: new Float32Array(n),
    angle: new Float32Array(n),
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const e = sphereSilhouette(C, { x: x0 + i * spacing, y: y0 + j * spacing, z: r }, r);
      const k = j * nx + i;
      g.dx[k] = e.dx;
      g.dy[k] = e.dy;
      g.a[k] = e.a;
      g.b[k] = e.b;
      g.angle[k] = e.angle;
    }
  }
  return g;
}

/** Bilinear lookup of the silhouette offset and axes at a table point (clamped to the grid). */
export function sampleSilhouette(g: SilhouetteGrid, x: number, y: number): SilhouetteEllipse {
  const fx = Math.min(g.nx - 1.000001, Math.max(0, (x - g.x0) / g.spacing));
  const fy = Math.min(g.ny - 1.000001, Math.max(0, (y - g.y0) / g.spacing));
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const tx = fx - i;
  const ty = fy - j;
  const k = j * g.nx + i;
  const lerp = (arr: Float32Array): number =>
    (1 - ty) * ((1 - tx) * (arr[k] as number) + tx * (arr[k + 1] as number)) +
    ty * ((1 - tx) * (arr[k + g.nx] as number) + tx * (arr[k + g.nx + 1] as number));
  // Angles: interpolate the doubled-angle unit vector (axes are π-periodic).
  let cs = 0;
  let sn = 0;
  for (const [kk, w] of [
    [k, (1 - tx) * (1 - ty)],
    [k + 1, tx * (1 - ty)],
    [k + g.nx, (1 - tx) * ty],
    [k + g.nx + 1, tx * ty],
  ] as const) {
    const an = 2 * (g.angle[kk] as number);
    cs += w * Math.cos(an);
    sn += w * Math.sin(an);
  }
  return { dx: lerp(g.dx), dy: lerp(g.dy), a: lerp(g.a), b: lerp(g.b), angle: Math.atan2(sn, cs) / 2 };
}
