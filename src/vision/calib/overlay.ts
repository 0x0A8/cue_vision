/** Table outline, pockets and expected marker corners reprojected into the camera image. */
import { markerCorners3D, type MarkerId, type MarkerLayout } from '../../engine/table/markers.ts';
import { computePockets, type PocketId } from '../../engine/table/pockets.ts';
import type { TableSpec } from '../../engine/table/spec.ts';
import { project, v3, type Intrinsics, type Pixel, type Pose } from '../rectify/cameraModel.ts';
import type { MarkerFit } from './types.ts';

export interface CalibrationOverlay {
  /** Cushion-nose outline at nose height, closed polyline (dense, so distortion shows). */
  readonly outline: readonly Pixel[];
  readonly pockets: readonly {
    readonly id: PocketId;
    readonly mouth: Pixel | null;
    readonly jaws: readonly [Pixel | null, Pixel | null];
  }[];
  /** Expected corners of each fitted marker under the solved camera. */
  readonly markers: readonly { readonly id: number; readonly corners: readonly (Pixel | null)[] }[];
  /** Head string (x = −L/4) on the cloth, two end points. */
  readonly headString: readonly [Pixel | null, Pixel | null];
}

export function projectOverlay(
  K: Intrinsics,
  pose: Pose,
  table: TableSpec,
  layout: MarkerLayout,
  fits: readonly MarkerFit[],
): CalibrationOverlay {
  const z = table.cushion.noseHeight;
  const hx = table.length / 2;
  const hy = table.width / 2;
  const P = (x: number, y: number, zz: number): Pixel | null => project(K, pose, v3(x, y, zz));
  const outline: Pixel[] = [];
  const corners = [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ] as const;
  for (let c = 0; c < 4; c++) {
    const a = corners[c] as readonly [number, number];
    const b = corners[(c + 1) % 4] as readonly [number, number];
    for (let i = 0; i < 24; i++) {
      const f = i / 24;
      const p = P(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, z);
      if (p) outline.push(p);
    }
  }
  if (outline[0]) outline.push(outline[0]);
  const pockets = computePockets(table).map((p) => ({
    id: p.id,
    mouth: P(p.mouth.x, p.mouth.y, z),
    jaws: [P(p.jaws[0].x, p.jaws[0].y, z), P(p.jaws[1].x, p.jaws[1].y, z)] as const,
  }));
  const markers = fits.map((f) => ({
    id: f.id,
    corners: markerCorners3D(table, layout, f.slot as MarkerId, f.k).map((c) => project(K, pose, c)),
  }));
  return {
    outline,
    pockets,
    markers,
    headString: [P(-table.length / 4, -hy, 0), P(-table.length / 4, hy, 0)],
  };
}
