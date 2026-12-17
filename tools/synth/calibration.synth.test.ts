import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VisionSession } from '../../src/vision/session.ts';
import type { CalibrationSolve } from '../../src/vision/calib/types.ts';
import { formatTable, mergeMetrics, percentile } from './metrics.ts';
import { randomScene, type ClothColor, type SynthScene } from './scene.ts';
import { ballPlaneError, calibrateScene, loadCv } from './testkit.ts';

const W = 1920;
const H = 1080;
const FRAMES = 4;
const CLOTHS: readonly ClothColor[] = ['green', 'blue', 'red', 'grey'];

interface Row {
  readonly name: string;
  readonly kind: string;
  readonly k1: number;
  readonly markers: number;
  readonly rms: number;
  readonly camErr: number;
  readonly camLateral: number;
  readonly fErrPct: number;
  readonly planeRms: number;
  readonly planeMax: number;
  readonly renderMs: number;
  readonly calibMs: number;
}

let session: VisionSession;
let angledTwoMarker = 0;
const rows: Row[] = [];

beforeAll(async () => {
  session = new VisionSession(await loadCv());
});

afterAll(() => {
  session.dispose();
  const summary = (kind: string) => {
    const r = rows.filter((x) => x.kind === kind);
    return {
      frames: r.length,
      rmsMax: Math.max(...r.map((x) => x.rms)),
      camErrMedian: percentile(r.map((x) => x.camErr), 0.5),
      camErrMax: Math.max(...r.map((x) => x.camErr)),
      camLateralMax: Math.max(...r.map((x) => x.camLateral)),
      planeRmsMedian: percentile(r.map((x) => x.planeRms), 0.5),
      planeRmsMax: Math.max(...r.map((x) => x.planeRms)),
      planeMaxMax: Math.max(...r.map((x) => x.planeMax)),
      renderMsMedian: percentile(r.map((x) => x.renderMs), 0.5),
      calibMsMedian: percentile(r.map((x) => x.calibMs), 0.5),
    };
  };
  mergeMetrics('calibration', {
    resolution: `${W}x${H}`,
    framesPerScene: FRAMES,
    overhead: summary('overhead'),
    angled: { ...summary('angled'), twoMarkerFramesExcluded: angledTwoMarker },
    overheadKnownLens: summary('overhead-lens'),
    rows,
  });
  console.log(
    `\n[calibration metrics]\n${formatTable([
      ['scene', 'k1', 'mk', 'rms px', 'cam mm', 'lat mm', 'f %', 'plane rms', 'plane max', 'render ms'],
      ...rows.map((r) => [r.name, r.k1.toFixed(3), r.markers, r.rms, r.camErr, r.camLateral, r.fErrPct, r.planeRms, r.planeMax, r.renderMs]),
    ])}`,
  );
});

function run(
  name: string,
  kind: string,
  scene: SynthScene,
  lens: { hfovDeg?: number; k1Prior?: number; fSigmaRel?: number; k1Sigma?: number } = {},
) {
  const t0 = performance.now();
  const { frame, result, renderMs } = calibrateScene(session, scene, FRAMES, lens);
  const calibMs = (performance.now() - t0 - renderMs) / FRAMES;
  const s = result.solve;
  expect(s?.ok, `${name}: ${JSON.stringify(s?.issues)}`).toBe(true);
  const ok = s as Extract<CalibrationSolve, { ok: true }>;
  const t = frame.truth;
  const C = ok.cameraCentre;
  const T = t.cameraCentre;
  const plane = ballPlaneError(t.intrinsics, t.pose, ok.intrinsics, ok.pose, scene.table.length, scene.table.width, scene.table.ballRadius);
  const row: Row = {
    name,
    kind: kind === 'angled' && ok.markers.length < 3 ? 'angled-2marker' : kind,
    k1: t.intrinsics.k1,
    markers: ok.markers.length,
    rms: ok.rms,
    camErr: Math.hypot(C.x - T.x, C.y - T.y, C.z - T.z),
    camLateral: Math.hypot(C.x - T.x, C.y - T.y),
    fErrPct: 100 * (ok.intrinsics.fx / t.intrinsics.fx - 1),
    planeRms: plane.rms,
    planeMax: plane.max,
    renderMs,
    calibMs,
  };
  rows.push(row);
  return { row, ok, result, frame };
}

describe('calibration on ray-traced frames (1920×1080, median of 4 noisy frames)', () => {
  it('overhead: 12 frames with and without k1, all cloth colours', () => {
    for (let i = 0; i < 12; i++) {
      const seed = 1000 + i;
      const scene = randomScene(seed, 'overhead', {
        width: W,
        height: H,
        cloth: CLOTHS[i % 4] as ClothColor,
        k1: i % 2 === 0 ? 0 : 'random',
        ballCount: 3,
      });
      const { row, result } = run(`oh-${seed}`, 'overhead', scene);
      expect(row.markers).toBe(4);
      expect(row.rms).toBeLessThan(1);
      // Overhead: f and camera height trade off (SPEC §6.2.4); lateral position is sharp.
      expect(row.camLateral).toBeLessThan(20);
      expect(row.planeRms).toBeLessThan(1.5);
      expect(row.planeMax).toBeLessThan(2.5);
      expect(result.health.find((h) => h.id === 'markers')?.status).toBe('pass');
      expect(result.health.find((h) => h.id === 'tilt')?.status).toBe('pass');
      expect(result.overlay?.outline.length).toBeGreaterThan(90);
    }
  });

  it('overhead with a calibrated lens profile: camera position within 20 mm', () => {
    for (let i = 0; i < 3; i++) {
      const seed = 1100 + i;
      const scene = randomScene(seed, 'overhead', { width: W, height: H, k1: i % 2 === 0 ? 0 : 'random', ballCount: 2 });
      const { row } = run(`ohL-${seed}`, 'overhead-lens', scene, {
        k1Prior: scene.camera.K.k1,
        fSigmaRel: 0.002,
        k1Sigma: 0.003,
      });
      expect(row.camErr).toBeLessThan(20);
      expect(row.planeRms).toBeLessThan(1.5);
    }
  });

  it('angled (35-55° from vertical): ≥ 12 frames calibrated', () => {
    let calibrated = 0;
    let attempts = 0;
    let twoMarker = 0;
    for (let seed = 2000; calibrated < 12 && attempts < 30; seed++, attempts++) {
      const i = seed - 2000;
      const k1Random = i % 2 === 1;
      const scene = randomScene(seed, 'angled', {
        width: W,
        height: H,
        cloth: CLOTHS[i % 4] as ClothColor,
        k1: k1Random ? 'random' : 0,
        fromVerticalDeg: [35, 55],
        ballCount: 3,
      });
      // k1 is barely observable from four marker squares in angled views (no plumb lines yet),
      // so angled calibration leans on the lens profile: k1 ≈ 0 ± 0.03 for an ISP-corrected
      // main lens, or a profile value 0.01 off the truth (± 0.02) for a distorted lens.
      const lens = k1Random
        ? { k1Prior: scene.camera.K.k1 + 0.01, k1Sigma: 0.02 }
        : { k1Sigma: 0.03 };
      const { row, ok } = run(`an-${seed}`, 'angled', scene, lens);
      // Far markers can be too foreshortened to decode (< ~10 px): two-marker fits are
      // reported but not held to the accuracy targets.
      if (ok.markers.length < 3) {
        twoMarker++;
        continue;
      }
      calibrated++;
      expect(row.rms).toBeLessThan(1);
      expect(row.camErr).toBeLessThan(20);
      expect(row.planeRms).toBeLessThan(1.5);
    }
    expect(calibrated).toBe(12);
    angledTwoMarker = twoMarker;
  });
});
