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
  readonly data64F: Float64Array;
  roi(rect: CvRect): CvMat;
  setTo(value: CvScalar, mask?: CvMat): CvMat;
  convertTo(dst: CvMat, rtype: number, alpha?: number, beta?: number): void;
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
  readonly CV_8UC3: number;
  readonly CV_8UC4: number;
  readonly CV_32S: number;
  readonly CV_32F: number;
  readonly CV_16SC2: number;
  readonly CV_16UC1: number;
  readonly CV_32FC1: number;
  readonly CV_32FC2: number;
  readonly COLOR_RGBA2GRAY: number;
  readonly COLOR_RGBA2RGB: number;
  readonly MORPH_OPEN: number;
  readonly MORPH_CLOSE: number;
  readonly MORPH_ELLIPSE: number;
  readonly HOUGH_GRADIENT: number;
  /** Absent from some builds; fall back to HOUGH_GRADIENT. */
  readonly HOUGH_GRADIENT_ALT?: number;
  readonly BORDER_REPLICATE: number;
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
  Point: new (x: number, y: number) => object;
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
  bitwise_and(a: CvMat, b: CvMat, dst: CvMat, mask?: CvMat): void;
  medianBlur(src: CvMat, dst: CvMat, ksize: number): void;
  boxFilter(
    src: CvMat,
    dst: CvMat,
    ddepth: number,
    ksize: CvSize,
    anchor: object,
    normalize: boolean,
    borderType: number,
  ): void;
  getStructuringElement(shape: number, ksize: CvSize): CvMat;
  morphologyEx(src: CvMat, dst: CvMat, op: number, kernel: CvMat): void;
  /** Returns the number of labels (background included). stats: CV_32S n×5, centroids: CV_64F n×2. */
  connectedComponentsWithStats(
    image: CvMat,
    labels: CvMat,
    stats: CvMat,
    centroids: CvMat,
    connectivity: number,
    ltype: number,
  ): number;
  filter2D(
    src: CvMat,
    dst: CvMat,
    ddepth: number,
    kernel: CvMat,
    anchor: object,
    delta: number,
    borderType: number,
  ): void;
  warpAffine(
    src: CvMat,
    dst: CvMat,
    M: CvMat,
    dsize: CvSize,
    flags: number,
    borderMode: number,
    borderValue: CvScalar,
  ): void;
  /** circles: CV_32FC3 1×n (x, y, r). */
  HoughCircles(
    image: CvMat,
    circles: CvMat,
    method: number,
    dp: number,
    minDist: number,
    param1: number,
    param2: number,
    minRadius: number,
    maxRadius: number,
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
