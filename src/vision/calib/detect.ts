/**
 * ArUco marker detection (OpenCV.js 5 `aruco_ArucoDetector`, DICT_4X4_50) with sub-pixel corner
 * refinement. Note: in OpenCV.js 5, `ids` comes back as a 1 × N Mat, so detections are counted
 * with `corners.size()` and read with `ids.data32S[i]`.
 */
import type { CvArucoDetector, CvDeletable, CvImageDataLike, CvMat, CvModule } from '../cv/types.ts';
import { refineMarkerCorners } from './cornerRefine.ts';
import type { MarkerDetection } from './types.ts';

export interface MarkerDetector {
  /** Detect markers in an 8-bit single-channel image. */
  detect(gray: CvMat): MarkerDetection[];
  delete(): void;
}

export function createMarkerDetector(cv: CvModule): MarkerDetector {
  const dict = cv.getPredefinedDictionary(cv.DICT_4X4_50);
  const params = new cv.aruco_DetectorParameters();
  params.cornerRefinementMethod = cv.CORNER_REFINE_SUBPIX;
  params.cornerRefinementWinSize = 4;
  params.relativeCornerRefinmentWinSize = 0.4;
  params.cornerRefinementMaxIterations = 50;
  params.cornerRefinementMinAccuracy = 0.01;
  params.adaptiveThreshWinSizeMin = 3;
  params.adaptiveThreshWinSizeMax = 33;
  params.adaptiveThreshWinSizeStep = 6;
  params.minMarkerPerimeterRate = 0.01;
  params.perspectiveRemovePixelPerCell = 8;
  const refine = new cv.aruco_RefineParameters(10, 3, true);
  const detector: CvArucoDetector = new cv.aruco_ArucoDetector(dict, params, refine);
  const owned: CvDeletable[] = [dict, params, refine, detector];
  return {
    detect(gray: CvMat): MarkerDetection[] {
      const corners = new cv.MatVector();
      const ids = new cv.Mat();
      const rejected = new cv.MatVector();
      try {
        detector.detectMarkers(gray, corners, ids, rejected);
        const out: MarkerDetection[] = [];
        const n = corners.size();
        for (let i = 0; i < n; i++) {
          const c = corners.get(i);
          try {
            const d = c.data32F;
            out.push({
              id: ids.data32S[i] ?? -1,
              corners: [
                { u: d[0] ?? 0, v: d[1] ?? 0 },
                { u: d[2] ?? 0, v: d[3] ?? 0 },
                { u: d[4] ?? 0, v: d[5] ?? 0 },
                { u: d[6] ?? 0, v: d[7] ?? 0 },
              ],
            });
          } finally {
            c.delete();
          }
        }
        return out;
      } finally {
        corners.delete();
        ids.delete();
        rejected.delete();
      }
    },
    delete(): void {
      for (const o of owned) o.delete();
    },
  };
}

/** RGBA image → new 8-bit gray Mat (caller deletes). */
export function rgbaToGray(cv: CvModule, image: CvImageDataLike): CvMat {
  const rgba = cv.matFromImageData(image);
  try {
    const gray = new cv.Mat();
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
    return gray;
  } finally {
    rgba.delete();
  }
}

export interface DetectOptions {
  /** Edge-fit corner refinement (default true). */
  readonly refine?: boolean;
  /**
   * When fewer than `expected` markers are found, run a second pass on a 2× upscaled copy
   * (helps far, foreshortened markers in angled views). Default 0 = off.
   */
  readonly expected?: number;
}

/**
 * Full detection pass on a gray image: ArUco detection, optional 2× upscaled second pass for
 * missing markers, then edge-fit corner refinement on the original-resolution pixels.
 */
export function detectMarkers(
  cv: CvModule,
  detector: MarkerDetector,
  gray: CvMat,
  opts: DetectOptions = {},
): MarkerDetection[] {
  let dets = detector.detect(gray);
  const expected = opts.expected ?? 0;
  if (dets.length < expected) {
    const up = new cv.Mat();
    try {
      cv.resize(gray, up, new cv.Size(gray.cols * 2, gray.rows * 2), 0, 0, cv.INTER_LINEAR);
      const seen = new Set(dets.map((d) => d.id));
      // Upscaled pixel centres: x_up = 2 x + 0.5.
      for (const d of detector.detect(up)) {
        if (seen.has(d.id)) continue;
        seen.add(d.id);
        const c = d.corners.map((p) => ({ u: (p.u - 0.5) / 2, v: (p.v - 0.5) / 2 }));
        dets.push({ id: d.id, corners: [c[0] ?? p0, c[1] ?? p0, c[2] ?? p0, c[3] ?? p0] });
      }
    } finally {
      up.delete();
    }
  }
  if (opts.refine !== false) {
    const img = { width: gray.cols, height: gray.rows, data: gray.data };
    dets = dets.map((d) => refineMarkerCorners(img, d));
  }
  return dets;
}

const p0 = { u: 0, v: 0 };
