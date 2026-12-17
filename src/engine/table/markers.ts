import type { Vec2 } from '../types.ts';
import { DIAMOND_SETBACK_MM } from './presets.ts';
import type { TableSpec } from './spec.ts';

/**
 * Calibration marker layout (docs/SPEC.md §5.1). Card geometry must match
 * scripts/gen-markers.mjs: a 55 mm ArUco square (DICT_4X4_50, 6 × 6 cells including the
 * border) inside a 70 mm white quiet zone, a 14 mm label band and a 10 mm pointed tip. The tip
 * touches the first long-rail diamond; the card body extends towards the corner pocket.
 */

/** 3D point in table millimetres (z up from the cloth). */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type MarkerId = 0 | 1 | 2 | 3;
export const MARKER_IDS: readonly MarkerId[] = [0, 1, 2, 3];

/** Side of the black ArUco square, including its one-cell black border. */
export const MARKER_SIZE_MM = 55;
/** White quiet zone around the black square. */
export const MARKER_QUIET_MM = 7.5;
export const MARKER_LABEL_MM = 14;
export const MARKER_TIP_MM = 10;
/** Card outline: width (quiet-zone square) and length (square + label band + tip). */
export const MARKER_CARD_WIDTH_MM = MARKER_SIZE_MM + 2 * MARKER_QUIET_MM;
export const MARKER_CARD_LENGTH_MM = MARKER_CARD_WIDTH_MM + MARKER_LABEL_MM + MARKER_TIP_MM;
/** Distance from the card tip (on the diamond) to the marker centre. */
export const MARKER_CENTRE_FROM_TIP_MM = MARKER_TIP_MM + MARKER_LABEL_MM + MARKER_CARD_WIDTH_MM / 2;
/** Default rail-top (marker plane) height above the cloth. */
export const DEFAULT_RAIL_TOP_HEIGHT_MM = 38;

/**
 * Where the four marker centres sit.
 * - `firstDiamond` (default): tip on the first long-rail diamond from each corner.
 * - `custom`: explicit centres in table mm, indexed by marker id.
 */
export type MarkerLayout =
  | { readonly kind: 'firstDiamond'; readonly railTopHeight: number }
  | {
      readonly kind: 'custom';
      readonly railTopHeight: number;
      readonly centres: readonly [Vec2, Vec2, Vec2, Vec2];
    };

export function defaultMarkerLayout(railTopHeight = DEFAULT_RAIL_TOP_HEIGHT_MM): MarkerLayout {
  return { kind: 'firstDiamond', railTopHeight };
}

/** Sign pattern of each marker position: 0 left/head, 1 left/foot, 2 right/foot, 3 right/head. */
const SIGNS: Readonly<Record<MarkerId, { readonly sx: 1 | -1; readonly sy: 1 | -1 }>> = {
  0: { sx: -1, sy: 1 },
  1: { sx: 1, sy: 1 },
  2: { sx: 1, sy: -1 },
  3: { sx: -1, sy: -1 },
};

/** Marker centre in the table plane (x, y), by id. */
export function markerCentre(spec: TableSpec, layout: MarkerLayout, id: MarkerId): Vec2 {
  if (layout.kind === 'custom') return layout.centres[id];
  const { sx, sy } = SIGNS[id];
  return {
    x: sx * ((3 * spec.length) / 8 + MARKER_CENTRE_FROM_TIP_MM),
    y: sy * (spec.width / 2 + DIAMOND_SETBACK_MM),
  };
}

/** Marker centre in 3D (on the rail top). */
export function markerCentre3D(spec: TableSpec, layout: MarkerLayout, id: MarkerId): Vec3 {
  const c = markerCentre(spec, layout, id);
  return { x: c.x, y: c.y, z: layout.railTopHeight };
}

/**
 * Unit "up" direction (towards the marker's top row) for rotation k = 0, in the table plane.
 * For the printed cards this points from the marker towards the tip, i.e. along the rail
 * towards the table centre line (x = 0). Markers on x = 0 point to +x.
 */
export function markerUp0(spec: TableSpec, layout: MarkerLayout, id: MarkerId): Vec2 {
  const c = markerCentre(spec, layout, id);
  return { x: c.x > 0 ? -1 : 1, y: 0 };
}

/** Rotate a plane vector by k quarter turns counter-clockwise (seen from above). */
export function rotateQuarter(v: Vec2, k: number): Vec2 {
  const q = ((k % 4) + 4) % 4;
  if (q === 0) return { x: v.x, y: v.y };
  if (q === 1) return { x: -v.y, y: v.x };
  if (q === 2) return { x: -v.x, y: -v.y };
  return { x: v.y, y: -v.x };
}

/**
 * The 4 corners of the black square in 3D, in OpenCV's ArUco corner order (top-left,
 * top-right, bottom-right, bottom-left of the marker image as printed), for a marker turned
 * k quarter turns counter-clockwise (seen from above) from its printed orientation.
 * The paper lies face up, so seen from above the marker is not mirrored:
 * right = up rotated 90° clockwise.
 */
export function markerCorners3D(
  spec: TableSpec,
  layout: MarkerLayout,
  id: MarkerId,
  k = 0,
): readonly [Vec3, Vec3, Vec3, Vec3] {
  const c = markerCentre(spec, layout, id);
  const u = rotateQuarter(markerUp0(spec, layout, id), k);
  const r = { x: u.y, y: -u.x };
  const a = MARKER_SIZE_MM / 2;
  const z = layout.railTopHeight;
  const p = (su: number, sr: number): Vec3 => ({
    x: c.x + a * (sr * r.x + su * u.x),
    y: c.y + a * (sr * r.y + su * u.y),
    z,
  });
  return [p(1, -1), p(1, 1), p(-1, 1), p(-1, -1)];
}

/**
 * Card outline (pentagon, tip first, then counter-clockwise seen from above) for a marker at
 * rotation k. The tip lies on the marker's "up" side, as printed.
 */
export function markerCardOutline(
  spec: TableSpec,
  layout: MarkerLayout,
  id: MarkerId,
  k = 0,
): readonly Vec2[] {
  const c = markerCentre(spec, layout, id);
  const u = rotateQuarter(markerUp0(spec, layout, id), k);
  const r = { x: u.y, y: -u.x };
  const hw = MARKER_CARD_WIDTH_MM / 2;
  const tip = MARKER_CENTRE_FROM_TIP_MM;
  const band = tip - MARKER_TIP_MM;
  const back = -hw;
  const at = (su: number, sr: number): Vec2 => ({
    x: c.x + su * u.x + sr * r.x,
    y: c.y + su * u.y + sr * r.y,
  });
  return [at(tip, 0), at(band, -hw), at(back, -hw), at(back, hw), at(band, hw)];
}

/** Throws a descriptive error for unusable layouts. */
export function validateMarkerLayout(layout: MarkerLayout): void {
  if (!(layout.railTopHeight >= 0 && layout.railTopHeight < 200)) {
    throw new Error('rail-top height must be between 0 and 200 mm');
  }
  if (layout.kind === 'firstDiamond') return;
  const cs = layout.centres;
  for (const c of cs) {
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) {
      throw new Error('marker centres must be finite');
    }
  }
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const a = cs[i] as Vec2;
      const b = cs[j] as Vec2;
      if (Math.hypot(a.x - b.x, a.y - b.y) < MARKER_CARD_WIDTH_MM) {
        throw new Error(`markers ${i} and ${j} overlap`);
      }
    }
  }
}
