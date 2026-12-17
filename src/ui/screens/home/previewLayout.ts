import {
  add,
  computePockets,
  dot,
  getPocket,
  ghostGeometry,
  normalize,
  scale,
  sub,
  type GhostGeometry,
  type TableSpec,
} from '../../../engine/index.ts';
import type { TableOverlay } from '../../table/Overlays.tsx';
import type { TableBall } from '../../table/TableSvg.tsx';

/**
 * A fixed mid-rack layout used to show the table renderer on Home. Geometry (ghost ball,
 * cut angle, stun tangent line) is computed by the engine, not hand-drawn.
 */
export function previewLayout(spec: TableSpec): {
  balls: TableBall[];
  overlay: TableOverlay;
  geometry: GhostGeometry;
} {
  const f = spec.length / 2540; // scale the 9 ft layout to the chosen table
  const g = spec.width / 1270;
  const at = (id: TableBall['id'], x: number, y: number, confidence?: number): TableBall => ({
    id,
    x: x * f,
    y: y * g,
    ...(confidence !== undefined ? { confidence } : {}),
  });
  const balls: TableBall[] = [
    at(0, 227, -358),
    at(5, 690, 330),
    at(1, -930, 360),
    at(2, -1020, -120),
    at(3, -80, -380),
    at(7, 520, -520),
    at(8, 280, 110),
    at(9, -160, 430),
    at(11, 930, -250),
    at(12, -610, -480, 0.42),
    at(14, 1060, 70),
  ];
  const cue = balls[0];
  const target = balls[1];
  if (cue === undefined || target === undefined) throw new Error('preview layout missing balls');
  const pocket = getPocket(computePockets(spec), 'footLeft');
  const geometry = ghostGeometry(cue, target, pocket.aim, spec.ballRadius);
  if (geometry === null) throw new Error('preview layout is degenerate');
  // Stun shot: cue ball leaves along the tangent line (SPEC §7.3 limit case).
  const tangent = normalize(
    sub(geometry.cueDir, scale(geometry.objectDir, dot(geometry.cueDir, geometry.objectDir))),
  );
  const overlay: TableOverlay = {
    aim: { from: cue, to: geometry.ghost },
    ghost: geometry.ghost,
    objectLine: { from: target, to: pocket.aim },
    cuePath: [
      geometry.ghost,
      add(geometry.ghost, scale(tangent, travelToCushion(spec, geometry.ghost, tangent, 520 * f))),
    ],
    targetPocket: pocket.id,
  };
  return { balls, overlay, geometry };
}

/** Distance along `dir` from `p` until the ball centre reaches a cushion line (capped at `max`). */
function travelToCushion(
  spec: TableSpec,
  p: { x: number; y: number },
  dir: { x: number; y: number },
  max: number,
): number {
  const bx = spec.length / 2 - spec.ballRadius;
  const by = spec.width / 2 - spec.ballRadius;
  let t = max;
  if (dir.x !== 0) t = Math.min(t, ((dir.x > 0 ? bx : -bx) - p.x) / dir.x);
  if (dir.y !== 0) t = Math.min(t, ((dir.y > 0 ? by : -by) - p.y) / dir.y);
  return Math.max(0, t);
}
