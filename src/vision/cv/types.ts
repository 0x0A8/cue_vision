/**
 * Minimal structural types for the parts of OpenCV.js we use. The package's bundled typings
 * omit the aruco module, so we declare exactly what we call and nothing more.
 */
export interface CvMat {
  readonly rows: number;
  readonly cols: number;
  readonly data32S: Int32Array;
  readonly data32F: Float32Array;
  roi(rect: CvRect): CvMat;
  copyTo(dst: CvMat): void;
  delete(): void;
}
export type CvRect = object;
export type CvScalar = object;
export interface CvMatVector {
  size(): number;
  get(i: number): CvMat;
  delete(): void;
}
export interface CvDeletable {
  delete(): void;
}
export interface CvArucoDetector extends CvDeletable {
  detectMarkers(image: CvMat, corners: CvMatVector, ids: CvMat, rejected: CvMatVector): void;
}

export interface CvModule {
  readonly CV_8UC1: number;
  readonly DICT_4X4_50: number;
  Mat: new (...args: unknown[]) => CvMat;
  MatVector: new () => CvMatVector;
  Rect: new (x: number, y: number, w: number, h: number) => CvRect;
  Scalar: new (...v: number[]) => CvScalar;
  getBuildInformation(): string;
  getPredefinedDictionary(dict: number): CvDeletable;
  generateImageMarker(
    dict: CvDeletable,
    id: number,
    sidePixels: number,
    out: CvMat,
    borderBits: number,
  ): void;
  aruco_DetectorParameters: new () => CvDeletable;
  aruco_RefineParameters: new (
    minRepDistance: number,
    errorCorrectionRate: number,
    checkAllOrders: boolean,
  ) => CvDeletable;
  aruco_ArucoDetector: new (
    dict: CvDeletable,
    params: CvDeletable,
    refine: CvDeletable,
  ) => CvArucoDetector;
  [key: string]: unknown;
}
