import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BallId } from '../../src/engine/types.ts';
import { VisionSession, type RectifiedImage } from '../../src/vision/session.ts';
import { rectToTable, tableToRect, rectifiedGeometry } from '../../src/vision/rectify/lut.ts';
import { buildSilhouetteGrid, sampleSilhouette } from '../../src/vision/rectify/silhouette.ts';
import { cameraCentre, type Intrinsics, type Pose } from '../../src/vision/rectify/cameraModel.ts';
import type { StoredCalibration } from '../../src/vision/calib/types.ts';
import { OUTPUT_DIR, formatTable, mergeMetrics } from './metrics.ts';
import { writePng } from './png.ts';
import { randomScene, type SynthBall, type SynthScene } from './scene.ts';
import { renderScene } from './render.ts';
import { calibrateScene, loadCv } from './testkit.ts';

let session: VisionSession;
const results: Record<string, unknown> = {};
const table: (string | number)[][] = [['scene', 'model', 'balls', 'mean mm', 'max mm', 'no-bias max mm']];

beforeAll(async () => {
  session = new VisionSession(await loadCv());
});
afterAll(() => {
  session.dispose();
  mergeMetrics('rectification', results);
  console.log(`\n[rectification metrics]\n${formatTable(table)}`);
});

/**
 * Eight cue balls under flat lighting, spread over the table (corners included). The colour
 * centroid used here as a stand-in detector needs crisp silhouettes: with directional light it
 * cannot tell a ball's dark side from its contact shadow (the Phase 3 detector handles shading).
 */
function placeBalls(scene: SynthScene): SynthScene {
  const ids: BallId[] = [0, 0, 0, 0, 0, 0, 0, 0];
  const L = scene.table.length;
  const W = scene.table.width;
  const R = scene.table.ballRadius;
  const spots = [
    // Near the corners, clear of the cushions and pockets (the measurement ring needs cloth).
    [-L / 2 + 4 * R, W / 2 - 4 * R],
    [L / 2 - 4 * R, -W / 2 + 4 * R],
    [L / 2 - 4.5 * R, W / 2 - 4.5 * R],
    [-L / 2 + 4.5 * R, -W / 2 + 4.5 * R],
    [0, 0],
    [L / 4, 0.2 * W],
    [-L / 4, -0.2 * W],
    [0.1 * L, -0.35 * W],
  ];
  const balls: SynthBall[] = ids.map((id, i) => ({
    id,
    x: spots[i]?.[0] ?? 0,
    y: spots[i]?.[1] ?? 0,
    orientation: scene.balls[0]?.orientation ?? [1, 0, 0, 0, 1, 0, 0, 0, 1],
  }));
  return { ...scene, balls, occluders: [], lights: [], ambient: 0.9, ambientOcclusion: false };
}

/**
 * Silhouette centroid of a white ball near (x, y) in the rectified image, table mm: pixels are
 * weighted by brightness between the cloth level (median over a ring just outside the
 * silhouette, semi-major `a`) and the ball level, so anti-aliased edges count fractionally and
 * dark pockets count as cloth.
 */
function measureBall(img: RectifiedImage, x: number, y: number, R: number, a: number): { x: number; y: number } {
  const s = img.pxPerMm;
  const cu = (x - img.x0) * s;
  const cv = (img.y0 - y) * s;
  const bright = (u: number, v: number): number => {
    const i = (Math.round(v) * img.width + Math.round(u)) * 4;
    return (img.data[i] ?? 0) + (img.data[i + 1] ?? 0) + (img.data[i + 2] ?? 0);
  };
  const ring: number[] = [];
  for (let k = 0; k < 64; k++) {
    const ang = (k / 64) * 2 * Math.PI;
    const rr = (a + (0.8 + 0.5 * (k % 2)) * R) * s;
    ring.push(bright(cu + rr * Math.cos(ang), cv + rr * Math.sin(ang)));
  }
  ring.sort((p, q) => p - q);
  const cloth = ring[32] ?? 0;
  const ball = bright(cu, cv);
  let su = 0;
  let sv = 0;
  let n = 0;
  const rad = (a + 0.5 * R) * s;
  for (let v = Math.floor(cv - rad); v <= cv + rad; v++) {
    for (let u = Math.floor(cu - rad); u <= cu + rad; u++) {
      if ((u - cu) ** 2 + (v - cv) ** 2 > rad * rad) continue;
      const w = Math.min(1, Math.max(0, (bright(u, v) - cloth) / (ball - cloth)));
      su += u * w;
      sv += v * w;
      n += w;
    }
  }
  return { x: img.x0 + su / n / s, y: img.y0 - sv / n / s };
}

function checkScene(name: string, scene: SynthScene, model: 'truth' | 'calibrated', k1Sigma?: number) {
  const frame = renderScene(scene);
  let cal: StoredCalibration;
  if (model === 'calibrated') {
    const { result } = calibrateScene(session, scene, 4, k1Sigma !== undefined ? { k1Sigma } : {});
    expect(result.calibration, JSON.stringify(result.solve?.issues)).not.toBeNull();
    cal = result.calibration as StoredCalibration;
    if (process.env.SYNTH_DEBUG) console.log('solve', JSON.stringify({ rms: cal.rms, markers: cal.markers, k: cal.intrinsics, truthK: frame.truth.intrinsics, C: cameraCentre(cal.pose), T: frame.truth.cameraCentre }));
  } else {
    cal = {
      version: 1,
      tableSpec: scene.table,
      markerLayout: scene.layout,
      intrinsics: frame.truth.intrinsics as Intrinsics,
      pose: frame.truth.pose as Pose,
      rms: 0,
      referenceMarkers: [],
      markers: [],
      createdAt: 0,
      deviceLabel: 'synth',
    };
  }
  session.setCalibration(cal);
  const img = session.rectify({ width: frame.width, height: frame.height, data: frame.rgba }, 2);
  if (process.env.SYNTH_DEBUG) writePng(`${OUTPUT_DIR}/rectified-${name}-${model}.png`, img.width, img.height, img.data);
  const grid = session.silhouetteGrid;
  expect(grid).not.toBeNull();
  const errs: number[] = [];
  const raw: number[] = [];
  for (const b of frame.truth.balls) {
    if (!b.visible) continue;
    const a0 = grid ? sampleSilhouette(grid, b.x, b.y).a : scene.table.ballRadius;
    const m = measureBall(img, b.x, b.y, scene.table.ballRadius, a0);
    const off = grid ? sampleSilhouette(grid, m.x, m.y) : { dx: 0, dy: 0 };
    raw.push(Math.hypot(m.x - b.x, m.y - b.y));
    if (process.env.SYNTH_DEBUG) console.log(name, model, b.id, (m.x - b.x).toFixed(2), (m.y - b.y).toFixed(2), off.dx.toFixed(2), off.dy.toFixed(2));
    errs.push(Math.hypot(m.x - off.dx - b.x, m.y - off.dy - b.y));
  }
  const mean = errs.reduce((a, e) => a + e, 0) / errs.length;
  const max = Math.max(...errs);
  results[`${name}-${model}`] = { balls: errs.length, meanMm: mean, maxMm: max, maxWithoutBiasMm: Math.max(...raw) };
  table.push([name, model, errs.length, mean, max, Math.max(...raw)]);
  expect(errs.length).toBeGreaterThanOrEqual(6);
  expect(max).toBeLessThan(1.5);
}

describe('rectification LUT on the ball-centre plane', () => {
  it('geometry helpers round-trip', () => {
    const scene = randomScene(1, 'overhead', { size: '9ft' });
    const g = rectifiedGeometry(scene.table, 0.5);
    expect(g.width).toBe(Math.round((2540 + 120) * 0.5) + 1);
    const p = tableToRect(g, 123, -456);
    const q = rectToTable(g, p.u, p.v);
    expect(q.x).toBeCloseTo(123, 9);
    expect(q.y).toBeCloseTo(-456, 9);
    expect(tableToRect(g, -1270 - 60, 635 + 60)).toEqual({ u: 0, v: 0 });
  });

  it('overhead scene: ball centres within 1.5 mm (true and calibrated camera)', () => {
    const scene = placeBalls(randomScene(3001, 'overhead', { width: 1920, height: 1080, cloth: 'green', k1: -0.05, size: '9ft' }));
    checkScene('overhead', scene, 'truth');
    checkScene('overhead', scene, 'calibrated');
  });

  it('angled scene: silhouette bias corrected, centres within 1.5 mm', () => {
    const scene = placeBalls(
      randomScene(3005, 'angled', { width: 1920, height: 1080, cloth: 'green', k1: 0, fromVerticalDeg: [38, 45], size: '8ft' }),
    );
    checkScene('angled', scene, 'truth');
    // Angled calibration uses the main-lens profile prior k1 ≈ 0 ± 0.03 (see calibration test).
    checkScene('angled', scene, 'calibrated', 0.03);
  });

  it('silhouette grid matches the SPEC approximation', () => {
    const scene = randomScene(5, 'overhead', { size: '9ft' });
    const C = { x: -1500, y: 0, z: 1800 };
    const grid = buildSilhouetteGrid(C, scene.table);
    const e = sampleSilhouette(grid, 1000, 0);
    const R = scene.table.ballRadius;
    const d = Math.hypot(2500, 1800 - R);
    const alpha = Math.atan2(2500, 1800 - R);
    const approx = (R * R * Math.tan(alpha)) / (d * Math.cos(alpha));
    expect(e.dx).toBeGreaterThan(0);
    expect(Math.abs(e.dy)).toBeLessThan(1e-3);
    expect(e.dx).toBeCloseTo(approx, 0);
    expect(e.a / R).toBeCloseTo(1 / Math.cos(alpha), 1);
    expect(e.b / R).toBeCloseTo(1, 1);
    expect(cameraCentre({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: { x: 1, y: 2, z: 3 } })).toEqual({ x: -1, y: -2, z: -3 });
  });
});
