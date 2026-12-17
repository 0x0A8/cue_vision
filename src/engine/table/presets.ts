/**
 * Playing-surface sizes measured between cushion noses, in millimetres.
 * See docs/SPEC.md §4.1.
 */
export type TableSizeId = '7ft' | '8ft' | '9ft';

export interface TableDimensions {
  readonly length: number;
  readonly width: number;
}

export const TABLE_PRESETS: Readonly<Record<TableSizeId, TableDimensions>> = {
  '7ft': { length: 1981, width: 991 },
  '8ft': { length: 2235, width: 1118 },
  '9ft': { length: 2540, width: 1270 },
};

/** Regulation ball diameter (2 1/4 in). */
export const BALL_DIAMETER_MM = 57.15;
export const BALL_RADIUS_MM = BALL_DIAMETER_MM / 2;

/** Default pocket mouth widths, jaw point to jaw point. */
export const DEFAULT_CORNER_MOUTH_MM = 114;
export const DEFAULT_SIDE_MOUTH_MM = 127;

/** WPA: sight (diamond) centres sit 3 11/16 in behind the cushion nose. */
export const DIAMOND_SETBACK_MM = 93.6;
