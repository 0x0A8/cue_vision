import type { CvModule } from './types.ts';

export interface CvCapabilities {
  readonly version: string;
  readonly threads: boolean;
  readonly aruco: boolean;
  /** ArUco round-trip: render marker 3 from DICT_4X4_50 and detect it again. */
  readonly arucoSelfTest: 'pass' | 'fail';
  readonly missing: readonly string[];
}

/** Functions the pipeline relies on (SPEC §0). Reported, not thrown, so the UI can explain. */
const REQUIRED = [
  'solvePnP',
  'remap',
  'convertMaps',
  'HoughCircles',
  'findContours',
  'fitEllipse',
  'distanceTransform',
  'connectedComponentsWithStats',
  'morphologyEx',
  'cvtColor',
  'calcOpticalFlowPyrLK',
  'aruco_ArucoDetector',
] as const;

export function probeCapabilities(cv: CvModule): CvCapabilities {
  const info = cv.getBuildInformation();
  const version = /General configuration for OpenCV ([\d.]+)/.exec(info)?.[1] ?? 'unknown';
  const threads = !/USE_PTHREADS=0/.test(info);
  const missing = REQUIRED.filter((name) => typeof cv[name] !== 'function');
  const aruco = !missing.includes('aruco_ArucoDetector');
  return { version, threads, aruco, arucoSelfTest: aruco ? arucoRoundTrip(cv) : 'fail', missing };
}

function arucoRoundTrip(cv: CvModule): 'pass' | 'fail' {
  const dict = cv.getPredefinedDictionary(cv.DICT_4X4_50);
  const params = new cv.aruco_DetectorParameters();
  const refine = new cv.aruco_RefineParameters(10, 3, true);
  const detector = new cv.aruco_ArucoDetector(dict, params, refine);
  const canvas = new cv.Mat(240, 240, cv.CV_8UC1, new cv.Scalar(255));
  const marker = new cv.Mat();
  const corners = new cv.MatVector();
  const ids = new cv.Mat();
  const rejected = new cv.MatVector();
  try {
    cv.generateImageMarker(dict, 3, 120, marker, 1);
    const roi = canvas.roi(new cv.Rect(60, 60, 120, 120));
    marker.copyTo(roi);
    roi.delete();
    detector.detectMarkers(canvas, corners, ids, rejected);
    return ids.rows === 1 && ids.data32S[0] === 3 ? 'pass' : 'fail';
  } finally {
    for (const m of [dict, params, refine, detector, canvas, marker, corners, ids, rejected]) {
      m.delete();
    }
  }
}
