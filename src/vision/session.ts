/**
 * Worker-side vision session: calibration from camera frames, re-verification, and the
 * rectified preview. Independent of the worker globals (takes RGBA images and an OpenCV
 * module), so it runs unchanged in Node tests.
 */
import { defaultMarkerLayout, type MarkerLayout } from '../engine/table/markers.ts';
import { createTableSpec, type TableSpec } from '../engine/table/spec.ts';
import { aggregateDetections } from './calib/aggregate.ts';
import { createMarkerDetector, detectMarkers, rgbaToGray, type MarkerDetector } from './calib/detect.ts';
import { clothValueSpread, healthChecklist } from './calib/health.ts';
import { projectOverlay, type CalibrationOverlay } from './calib/overlay.ts';
import { solveCalibration } from './calib/solve.ts';
import type {
  CalibrationSolve,
  HealthItem,
  MarkerDetection,
  RgbaImage,
  StoredCalibration,
} from './calib/types.ts';
import { verifyCalibration, type VerificationResult } from './calib/verify.ts';
import type { CvMat, CvModule } from './cv/types.ts';
import { cameraCentre } from './rectify/cameraModel.ts';
import { createRectifier, rectifiedGeometry, type Rectifier } from './rectify/lut.ts';
import { buildSilhouetteGrid, type SilhouetteGrid } from './rectify/silhouette.ts';

/** Table, marker layout and lens settings used for calibration. */
export interface CalibrationConfig {
  readonly table: TableSpec;
  readonly layout: MarkerLayout;
  /** Lens horizontal FOV, degrees (1×: 66, 0.5×: 105). */
  readonly hfovDeg: number;
  /** Lens k1 prior (default 0). */
  readonly k1Prior?: number;
  /** Prior sigma of f relative to the HFOV value (default 0.15; small for a measured lens). */
  readonly fSigmaRel?: number;
  /** Prior sigma of k1 (default 0.1). */
  readonly k1Sigma?: number;
  /** Frames in the rolling median window (default 10). */
  readonly windowFrames?: number;
  readonly deviceLabel?: string;
}

/** Everything the Calibrate screen needs after each frame. */
export interface CalibrationResult {
  /** Frames currently in the median window. */
  readonly framesInWindow: number;
  /** Markers detected in this frame (raw boxes for drawing). */
  readonly detections: readonly MarkerDetection[];
  /** Solve from the median of the window (null until any marker is seen). */
  readonly solve: CalibrationSolve | null;
  readonly health: readonly HealthItem[];
  /** Reprojected table outline / pockets / markers, when solved. */
  readonly overlay: CalibrationOverlay | null;
  /** Ready-to-persist calibration, when solved. Send it back with `setCalibration`. */
  readonly calibration: StoredCalibration | null;
  readonly timings: { readonly detectMs: number; readonly solveMs: number };
}

export interface RectifiedImage extends RgbaImage {
  readonly pxPerMm: number;
  /** Table coordinates of pixel (0, 0); u → +x, v → −y. */
  readonly x0: number;
  readonly y0: number;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class VisionSession {
  private readonly cv: CvModule;
  private readonly detector: MarkerDetector;
  private config: CalibrationConfig = {
    table: createTableSpec('9ft'),
    layout: defaultMarkerLayout(),
    hfovDeg: 66,
  };
  private window: MarkerDetection[][] = [];
  private active: StoredCalibration | null = null;
  private rectifiers = new Map<number, Rectifier>();
  private silhouette: SilhouetteGrid | null = null;

  constructor(cv: CvModule) {
    this.cv = cv;
    this.detector = createMarkerDetector(cv);
  }

  configure(config: CalibrationConfig): void {
    this.config = config;
    this.window = [];
  }

  resetCalibration(): void {
    this.window = [];
  }

  /** Detect markers in one RGBA frame (refined corners). */
  detect(img: RgbaImage, expected = 4): MarkerDetection[] {
    const gray = rgbaToGray(this.cv, img);
    try {
      return detectMarkers(this.cv, this.detector, gray, { expected });
    } finally {
      gray.delete();
    }
  }

  /** Add a frame to the calibration window and solve from the median corners. */
  calibrateFrame(img: RgbaImage, timestamp = Date.now()): CalibrationResult {
    const t0 = now();
    const dets = this.detect(img);
    const t1 = now();
    this.window.push(dets);
    const size = this.config.windowFrames ?? 10;
    while (this.window.length > size) this.window.shift();
    const agg = aggregateDetections(this.window, Math.max(1, Math.ceil(this.window.length / 2)));
    const cfg = this.config;
    const solve =
      agg.markers.length > 0
        ? solveCalibration({
            detections: agg.markers,
            width: img.width,
            height: img.height,
            hfovDeg: cfg.hfovDeg,
            table: cfg.table,
            layout: cfg.layout,
            ...(cfg.k1Prior !== undefined ? { k1Prior: cfg.k1Prior } : {}),
            ...(cfg.fSigmaRel !== undefined ? { fSigmaRel: cfg.fSigmaRel } : {}),
            ...(cfg.k1Sigma !== undefined ? { k1Sigma: cfg.k1Sigma } : {}),
          })
        : null;
    const t2 = now();
    const ok = solve?.ok === true ? solve : null;
    const markersFound = dets.filter((d) => d.id >= 0 && d.id <= 3).length;
    const health = healthChecklist({
      solve,
      markersFound,
      table: cfg.table,
      jitterPx: this.window.length >= 2 ? agg.jitterPx : null,
      clothSpread: ok ? clothValueSpread(img, ok.intrinsics, ok.pose, cfg.table) : null,
    });
    return {
      framesInWindow: this.window.length,
      detections: dets,
      solve,
      health,
      overlay: ok ? projectOverlay(ok.intrinsics, ok.pose, cfg.table, cfg.layout, ok.markers) : null,
      calibration: ok
        ? {
            version: 1,
            tableSpec: cfg.table,
            markerLayout: cfg.layout,
            intrinsics: ok.intrinsics,
            pose: ok.pose,
            rms: ok.rms,
            referenceMarkers: agg.markers,
            markers: ok.markers,
            createdAt: timestamp,
            deviceLabel: cfg.deviceLabel ?? '',
          }
        : null,
      timings: { detectMs: t1 - t0, solveMs: t2 - t1 },
    };
  }

  /** Make a calibration active (rebuilds rectification maps lazily). */
  setCalibration(cal: StoredCalibration | null): void {
    this.active = cal;
    for (const r of this.rectifiers.values()) r.delete();
    this.rectifiers.clear();
    this.silhouette = cal ? buildSilhouetteGrid(cameraCentre(cal.pose), cal.tableSpec) : null;
    if (cal) this.config = { ...this.config, table: cal.tableSpec, layout: cal.markerLayout };
  }

  get calibration(): StoredCalibration | null {
    return this.active;
  }

  get silhouetteGrid(): SilhouetteGrid | null {
    return this.silhouette;
  }

  /** Rectifier for the active calibration at a given scale (cached per scale). */
  rectifier(pxPerMm: number): Rectifier {
    const cal = this.active;
    if (!cal) throw new Error('no active calibration');
    let r = this.rectifiers.get(pxPerMm);
    if (!r) {
      r = createRectifier(this.cv, cal.intrinsics, cal.pose, rectifiedGeometry(cal.tableSpec, pxPerMm));
      this.rectifiers.set(pxPerMm, r);
    }
    return r;
  }

  /** Rectified RGBA view of a frame on the ball-centre plane. */
  rectify(img: RgbaImage, pxPerMm = 0.5): RectifiedImage {
    const r = this.rectifier(pxPerMm);
    const src = this.cv.matFromImageData(img);
    const dst: CvMat = new this.cv.Mat();
    try {
      r.rectify(src, dst);
      const g = r.geometry;
      return {
        width: g.width,
        height: g.height,
        data: new Uint8ClampedArray(dst.data.slice(0, g.width * g.height * 4)),
        pxPerMm,
        x0: g.x0,
        y0: g.y0,
      };
    } finally {
      src.delete();
      dst.delete();
    }
  }

  /**
   * Re-verify the active calibration against a frame (SPEC §6.3). On 'moved' the re-solved
   * pose becomes active (game state is in table coordinates, so it survives).
   */
  verify(img: RgbaImage): VerificationResult {
    const cal = this.active;
    if (!cal) throw new Error('no active calibration');
    const dets = this.detect(img, cal.markers.length);
    const res = verifyCalibration(cal, dets);
    if (res.status === 'moved' && res.resolved?.ok === true) {
      this.setCalibration({
        ...cal,
        pose: res.resolved.pose,
        rms: res.resolved.rms,
        markers: res.resolved.markers,
        referenceMarkers: dets,
      });
    }
    return res;
  }

  dispose(): void {
    for (const r of this.rectifiers.values()) r.delete();
    this.rectifiers.clear();
    this.detector.delete();
  }
}
