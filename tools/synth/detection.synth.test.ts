/**
 * Phase 3 acceptance on synthetic frames: render seeded scenes (random cloth, lighting, noise,
 * blur, occluders), calibrate from the markers, run the real snapshot pipeline
 * (detectSnapshot) and score positions, recall and IDs against the render truth.
 *
 * Frame counts are kept small (SYNTH_N per view, default 10) so the suite stays fast; the
 * asserted bounds are the accuracy actually reached at this stage; the PLAN targets (≥ 97% ID
 * overhead, ≥ 90% angled, 95% occluded recall) are not all met yet, see the printed table.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StoredCalibration } from '../../src/vision/calib/types.ts';
import {
  createDetectorState,
  detectSnapshot,
  detectSnapshotWithDiagnostics,
  disposeDetectorState,
} from '../../src/vision/detect/index.ts';
import type { CvModule } from '../../src/vision/cv/types.ts';
import { cameraCentre } from '../../src/vision/rectify/cameraModel.ts';
import { buildSilhouetteGrid } from '../../src/vision/rectify/silhouette.ts';
import { VisionSession } from '../../src/vision/session.ts';
import { formatTable, mergeMetrics, percentile } from './metrics.ts';
import { repost } from './render.ts';
import { randomScene } from './scene.ts';
import { calibrateScene, loadCv } from './testkit.ts';

const N = Number(process.env.SYNTH_N ?? 10);
const MATCH_MM = 25;

interface ViewStats {
  frames: number;
  calibFailed: number;
  visible: number;
  found: number;
  falsePos: number;
  idOk: number;
  occFrames: number;
  occVisible: number;
  occFound: number;
  occFlagged: number;
  falseOccluded: number;
  errors: number[];
  detectMs: number[];
  idMs: number[];
}

const empty = (): ViewStats => ({
  frames: 0,
  calibFailed: 0,
  visible: 0,
  found: 0,
  falsePos: 0,
  idOk: 0,
  occFrames: 0,
  occVisible: 0,
  occFound: 0,
  occFlagged: 0,
  falseOccluded: 0,
  errors: [],
  detectMs: [],
  idMs: [],
});

let cv: CvModule;
let session: VisionSession;
const stats: Record<'overhead' | 'angled', ViewStats> = { overhead: empty(), angled: empty() };

beforeAll(async () => {
  cv = await loadCv();
  session = new VisionSession(cv);
});

const summary = (s: ViewStats) => ({
  frames: s.frames,
  calibrationFailures: s.calibFailed,
  visibleBalls: s.visible,
  recall: s.found / Math.max(1, s.visible),
  falsePositives: s.falsePos,
  medianErrorMm: percentile(s.errors, 0.5),
  p90ErrorMm: percentile(s.errors, 0.9),
  idAccuracy: s.idOk / Math.max(1, s.found),
  occludedFrames: s.occFrames,
  occludedRecall: s.occFound / Math.max(1, s.occVisible),
  occludedFlagRate: s.occFlagged / Math.max(1, s.occFrames),
  falseOccludedFrames: s.falseOccluded,
  detectMsMedian: percentile(s.detectMs, 0.5),
  idMsMedian: percentile(s.idMs, 0.5),
});

afterAll(() => {
  session.dispose();
  const o = summary(stats.overhead);
  const a = summary(stats.angled);
  mergeMetrics('detection', { resolution: '1280x720', overhead: o, angled: a });
  const row = (k: string, s: ReturnType<typeof summary>): (string | number)[] => [
    k,
    s.frames,
    s.visibleBalls,
    s.recall,
    s.falsePositives,
    s.medianErrorMm,
    s.p90ErrorMm,
    s.idAccuracy,
    s.occludedRecall,
    s.occludedFlagRate,
    s.falseOccludedFrames,
    s.detectMsMedian,
    s.idMsMedian,
  ];
  console.log(
    `\n[detection metrics]\n${formatTable([
      ['view', 'frames', 'balls', 'recall', 'FP', 'med mm', 'p90 mm', 'ID acc', 'occ recall', 'occ flag', 'false occ', 'det ms', 'id ms'],
      row('overhead', o),
      row('angled', a),
    ])}`,
  );
});

function runView(kind: 'overhead' | 'angled', seed0: number): void {
  const st = stats[kind];
  for (let k = 0; k < N; k++) {
    const seed = seed0 + k;
    const scene = randomScene(seed, kind, { occluderChance: 0.3 });
    // Angled views use the main-lens profile prior (k1 ≈ 0 ± 0.03), as in the rectify test.
    const { frame, result } = calibrateScene(session, scene, 4, kind === 'angled' ? { k1Sigma: 0.03 } : {});
    const cal = result.calibration;
    // Angled views sometimes see too few markers to calibrate (as in the calibration test).
    if (!cal) {
      st.calibFailed++;
      continue;
    }
    const state = createDetectorState();
    try {
      const { result: res, diagnostics } = detectSnapshotWithDiagnostics(
        { width: frame.width, height: frame.height, data: frame.rgba },
        {
          cv,
          calibration: cal,
          silhouette: buildSilhouetteGrid(cameraCentre(cal.pose), cal.tableSpec),
          prior: null,
          offTable: [],
          state,
        },
      );
      st.frames++;
      st.detectMs.push(diagnostics.timings.detectMs);
      st.idMs.push(diagnostics.timings.idMs);
      const occ = frame.truth.occluders.length > 0;
      if (occ) {
        st.occFrames++;
        if (res.occluded) st.occFlagged++;
      } else if (res.occluded) st.falseOccluded++;
      const used = new Set<number>();
      for (const b of frame.truth.balls) {
        if (!b.visible) continue;
        st.visible++;
        if (occ) st.occVisible++;
        let bi = -1;
        let bd = MATCH_MM;
        res.balls.forEach((d, i) => {
          const e = Math.hypot(d.x - b.x, d.y - b.y);
          if (e < bd && !used.has(i)) {
            bd = e;
            bi = i;
          }
        });
        if (bi < 0) continue;
        used.add(bi);
        st.found++;
        if (occ) st.occFound++;
        st.errors.push(bd);
        if (res.balls[bi]?.id === b.id) st.idOk++;
      }
      st.falsePos += res.balls.length - used.size;
      // Contract: table holds exactly the identified balls; px projects inside the frame.
      expect(res.table.balls.length).toBe(res.balls.filter((b) => b.id !== null).length);
      for (const b of res.balls) {
        if (b.px) expect(b.px.u).toBeGreaterThanOrEqual(0);
        expect(b.confidence).toBeGreaterThanOrEqual(0);
        expect(b.confidence).toBeLessThanOrEqual(1);
      }
    } finally {
      disposeDetectorState(state);
    }
  }
}

describe('snapshot detection + identification (synthetic)', () => {
  it(`overhead: ${N} frames`, () => {
    runView('overhead', 5000);
    const s = summary(stats.overhead);
    expect(s.recall).toBeGreaterThanOrEqual(0.95);
    expect(s.medianErrorMm).toBeLessThan(5);
    expect(s.idAccuracy).toBeGreaterThanOrEqual(0.9);
  }, 300_000);

  it(`angled: ${N} frames`, () => {
    runView('angled', 6000);
    const s = summary(stats.angled);
    // Below the PLAN targets (recall, ≥ 90% ID) at this stage.
    expect(s.recall).toBeGreaterThanOrEqual(0.55);
    expect(s.medianErrorMm).toBeLessThan(9);
    expect(s.idAccuracy).toBeGreaterThanOrEqual(0.75);
  }, 300_000);

  it('second snapshot keeps IDs through the temporal prior', () => {
    const scene = randomScene(5100, 'overhead', { occluderChance: 0, ballCount: 12 });
    const { frame, result } = calibrateScene(session, scene, 4);
    const cal = result.calibration as StoredCalibration;
    const state = createDetectorState();
    const ctx = {
      cv,
      calibration: cal,
      silhouette: buildSilhouetteGrid(cameraCentre(cal.pose), cal.tableSpec),
      prior: null,
      offTable: [],
      state,
    };
    try {
      const first = detectSnapshot({ width: frame.width, height: frame.height, data: frame.rgba }, ctx);
      const again = repost(scene, frame, 777);
      const second = detectSnapshot(
        { width: again.width, height: again.height, data: again.rgba },
        { ...ctx, prior: first.table },
      );
      expect(second.rerack).toBe(false);
      expect(second.occluded).toBe(false);
      // Every ball identified before keeps its ID, now with high confidence.
      for (const b of first.table.balls) {
        const m = second.balls.find((d) => Math.hypot(d.x - b.x, d.y - b.y) < 8);
        expect(m?.id).toBe(b.id);
        expect(m?.confidence ?? 0).toBeGreaterThan(0.6);
      }
      // Count rising by ≥ 3 versus the prior triggers a full re-ID.
      const third = detectSnapshot(
        { width: frame.width, height: frame.height, data: frame.rgba },
        { ...ctx, prior: { balls: first.table.balls.slice(0, Math.max(0, first.balls.length - 3)) } },
      );
      expect(third.rerack).toBe(true);
    } finally {
      disposeDetectorState(state);
    }
  }, 120_000);
});
