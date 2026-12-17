import {
  BALL_RADIUS_MM,
  DEFAULT_CORNER_MOUTH_MM,
  DEFAULT_SIDE_MOUTH_MM,
  TABLE_PRESETS,
  type TableSizeId,
} from './presets.ts';

/**
 * Static description of a table. Coordinates: mm, origin at the centre of the playing surface,
 * +x towards the foot (head end at -x), +y to the left when standing at the head end, z up.
 */
export interface TableSpec {
  readonly size: TableSizeId | 'custom';
  readonly length: number;
  readonly width: number;
  readonly ballRadius: number;
  readonly cornerMouth: number;
  readonly sideMouth: number;
  readonly cushion: {
    readonly restitution: number;
    readonly tangential: number;
    readonly noseHeight: number;
  };
  readonly cloth: {
    readonly muSlide: number;
    readonly muRoll: number;
  };
}

export interface TableSpecOverrides {
  readonly length?: number;
  readonly width?: number;
  readonly cornerMouth?: number;
  readonly sideMouth?: number;
}

export function createTableSpec(
  size: TableSizeId | 'custom',
  overrides: TableSpecOverrides = {},
): TableSpec {
  const base = size === 'custom' ? TABLE_PRESETS['9ft'] : TABLE_PRESETS[size];
  const spec: TableSpec = {
    size,
    length: overrides.length ?? base.length,
    width: overrides.width ?? base.width,
    ballRadius: BALL_RADIUS_MM,
    cornerMouth: overrides.cornerMouth ?? DEFAULT_CORNER_MOUTH_MM,
    sideMouth: overrides.sideMouth ?? DEFAULT_SIDE_MOUTH_MM,
    cushion: { restitution: 0.75, tangential: 0.9, noseHeight: 36 },
    cloth: { muSlide: 0.2, muRoll: 0.01 },
  };
  validateTableSpec(spec);
  return spec;
}

/** Throws a descriptive error for physically impossible tables. */
export function validateTableSpec(spec: TableSpec): void {
  const d = spec.ballRadius * 2;
  if (!(spec.length > 0 && spec.width > 0)) throw new Error('table dimensions must be positive');
  if (spec.width > spec.length) throw new Error('table width must not exceed length');
  if (spec.cornerMouth <= d || spec.sideMouth <= d) {
    throw new Error('pocket mouths must be wider than a ball');
  }
  if (spec.sideMouth >= spec.length / 2) throw new Error('side pocket mouth too wide');
  if (spec.cornerMouth / Math.SQRT2 >= spec.width / 2)
    throw new Error('corner pocket mouth too wide');
}
