/**
 * Minimal structural types for the parts of OpenCV.js we use. The package's bundled typings
 * omit the aruco module, so we declare exactly what we call and nothing more.
 */
export interface CvMat {
  readonly rows: number;
  readonly cols: number;
  readonly data: Uint8Array;
  readonly data32S: Int32Array;
  readonly data32F: Float32Array;
  readonly data16S: Int16Array;
  readonly data16U: Uint16Array;
  roi(rect: CvRect): CvMat;
  copyTo(dst: CvMat): void;
  type(): number;
  channels(): number;
  empty(): boolean;
  delete(): void;
}
export interface CvSize {
  readonly width: number;
  readonly height: number;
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
/** aruco::DetectorParameters fields we set (embind value object with writable fields). */
export interface CvArucoDetectorParameters extends CvDeletable {
  cornerRefinementMethod: number;
  cornerRefinementWinSize: number;
  relativeCornerRefinmentWinSize: number;
  cornerRefinementMaxIterations: number;
  cornerRefinementMinAccuracy: number;
  adaptiveThreshWinSizeMin: number;
  adaptiveThreshWinSizeMax: number;
  adaptiveThreshWinSizeStep: number;
  minMarkerPerimeterRate: number;
  perspectiveRemovePixelPerCell: number;
}
/** Minimal RGBA image shape accepted by matFromImageData (ImageData satisfies it). */
export interface CvImageDataLike {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
export interface CvArucoDetector extends CvDeletable {
  detectMarkers(image: CvMat, corners: CvMatVector, ids: CvMat, rejected: CvMatVector): void;
}

export interface CvModule {
  readonly CV_8UC1: number;
  readonly CV_8UC4: number;
  readonly CV_16SC2: number;
  readonly CV_16UC1: number;
  readonly CV_32FC1: number;
  readonly CV_32FC2: number;
  readonly COLOR_RGBA2GRAY: number;
  readonly COLOR_RGBA2RGB: number;
  readonly INTER_LINEAR: number;
  readonly INTER_AREA: number;
  readonly BORDER_CONSTANT: number;
  readonly CORNER_REFINE_NONE: number;
  readonly CORNER_REFINE_SUBPIX: number;
  readonly CORNER_REFINE_CONTOUR: number;
  readonly DICT_4X4_50: number;
  Mat: new (...args: unknown[]) => CvMat;
  MatVector: new () => CvMatVector;
  Rect: new (x: number, y: number, w: number, h: number) => CvRect;
  Scalar: new (...v: number[]) => CvScalar;
  Size: new (w: number, h: number) => CvSize;
  getBuildInformation(): string;
  matFromImageData(img: CvImageDataLike): CvMat;
  matFromArray(rows: number, cols: number, type: number, data: ArrayLike<number>): CvMat;
  cvtColor(src: CvMat, dst: CvMat, code: number, dstCn?: number): void;
  resize(src: CvMat, dst: CvMat, size: CvSize, fx: number, fy: number, interpolation: number): void;
  convertMaps(
    map1: CvMat,
    map2: CvMat,
    dstmap1: CvMat,
    dstmap2: CvMat,
    dstmap1type: number,
    nninterpolation: boolean,
  ): void;
  remap(
    src: CvMat,
    dst: CvMat,
    map1: CvMat,
    map2: CvMat,
    interpolation: number,
    borderMode: number,
    borderValue: CvScalar,
  ): void;
  getPredefinedDictionary(dict: number): CvDeletable;
  generateImageMarker(
    dict: CvDeletable,
    id: number,
    sidePixels: number,
    out: CvMat,
    borderBits: number,
  ): void;
  aruco_DetectorParameters: new () => CvArucoDetectorParameters;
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
