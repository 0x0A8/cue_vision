/**
 * Low-res rectified images for the motion loop (SPEC §6.1: 0.25 px/mm on the ball plane) and
 * their masks. One `cv.remap` of the camera frame into a persistent RGBA Mat, then a gray
 * conversion at low resolution; the Mats are reused frame to frame.
 */
import type { TableSpec } from '../../engine/table/spec.ts';
import { computePockets } from '../../engine/table/pockets.ts';
import type { RgbaImage } from '../calib/types.ts';
import type { CvMat, CvModule } from '../cv/types.ts';
import { rectToTable, type RectifiedGeometry, type Rectifier } from '../rectify/lut.ts';
import type { SilhouetteGrid } from '../rectify/silhouette.ts';

export const LOW_RES_PX_PER_MM = 0.25;

export interface LowResFrame {
  readonly width: number;
  readonly height: number;
  /** RGBA, width × height × 4 (a copy owned by the caller). */
  readonly rgba: Uint8Array;
  /** Gray, width × height (a copy owned by the caller). */
  readonly gray: Uint8Array;
}

export interface LowResMasks {
  readonly width: number;
  readonly height: number;
  /** Playing surface (between the cushion noses). */
  readonly table: Uint8Array;
  /** Indices of the playing-surface pixels. */
  readonly tableIdx: Int32Array;
  /**
   * Rail band: beyond the cushion noses by more than a ball silhouette can overhang, except
   * around the pockets. Anything changing here is a person (arm, cue, body), never a ball.
   */
  readonly band: Uint8Array;
  /** Where balls can appear: everything except the band. */
  readonly roi: Uint8Array;
  readonly roiIdx: Int32Array;
}

/** Largest silhouette overhang beyond the true ball footprint on the grid, mm. */
export function maxSilhouetteOverhang(g: SilhouetteGrid | null, R: number): number {
  if (!g) return 0;
  let m = 0;
  for (let i = 0; i < g.a.length; i++) {
    const over = (g.a[i] as number) - R + Math.hypot(g.dx[i] as number, g.dy[i] as number);
    if (over > m) m = over;
  }
  return m;
}

export function buildLowResMasks(
  g: RectifiedGeometry,
  table: TableSpec,
  silhouette: SilhouetteGrid | null,
): LowResMasks {
  const { width: w, height: h } = g;
  const hx = table.length / 2;
  const hy = table.width / 2;
  const R = table.ballRadius;
  // Keep at least ~15 mm of band inside the rectified margin.
  const off = Math.min(15 + maxSilhouetteOverhang(silhouette, R), g.marginMm - 15);
  const pockets = computePockets(table);
  const pocketZones = pockets.map((p) => ({
    x: p.mouth.x,
    y: p.mouth.y,
    r: (p.kind === 'corner' ? 0.75 : 0.6) * p.width + R,
  }));
  const t = new Uint8Array(w * h);
  const band = new Uint8Array(w * h);
  const roi = new Uint8Array(w * h);
  const tIdx: number[] = [];
  const rIdx: number[] = [];
  for (let v = 0; v < h; v++) {
    for (let u = 0; u < w; u++) {
      const i = v * w + u;
      const { x, y } = rectToTable(g, u, v);
      if (Math.abs(x) <= hx && Math.abs(y) <= hy) {
        t[i] = 1;
        tIdx.push(i);
      }
      const outside = Math.abs(x) > hx + off || Math.abs(y) > hy + off;
      const nearPocket = pocketZones.some((z) => Math.hypot(x - z.x, y - z.y) < z.r);
      if (outside && !nearPocket) band[i] = 1;
      else {
        roi[i] = 1;
        rIdx.push(i);
      }
    }
  }
  return {
    width: w,
    height: h,
    table: t,
    tableIdx: Int32Array.from(tIdx),
    band,
    roi,
    roiIdx: Int32Array.from(rIdx),
  };
}

/** Rectifies camera frames to low-res RGBA + gray, reusing its Mats. Call `delete()`. */
export class LowResImager {
  private readonly cv: CvModule;
  private src: CvMat | null = null;
  private readonly dst: CvMat;
  private readonly gray: CvMat;

  constructor(cv: CvModule) {
    this.cv = cv;
    this.dst = new cv.Mat();
    this.gray = new cv.Mat();
  }

  /** Copy an RGBA frame into a persistent source Mat (reallocated when the size changes). */
  private load(img: RgbaImage): CvMat {
    const cv = this.cv;
    if (!this.src || this.src.rows !== img.height || this.src.cols !== img.width) {
      this.src?.delete();
      this.src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
    }
    this.src.data.set(img.data);
    return this.src;
  }

  process(img: RgbaImage, rectifier: Rectifier): LowResFrame {
    const src = this.load(img);
    rectifier.rectify(src, this.dst);
    this.cv.cvtColor(this.dst, this.gray, this.cv.COLOR_RGBA2GRAY);
    const g = rectifier.geometry;
    const n = g.width * g.height;
    return {
      width: g.width,
      height: g.height,
      rgba: this.dst.data.slice(0, n * 4),
      gray: this.gray.data.slice(0, n),
    };
  }

  delete(): void {
    this.src?.delete();
    this.src = null;
    this.dst.delete();
    this.gray.delete();
  }
}
