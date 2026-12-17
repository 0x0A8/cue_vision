/**
 * Phase 3/6 live loop on synthetic motion sequences (docs/PLAN.md Phase 6 targets):
 * - tracking accuracy: object-ball direction error and first-contact accuracy over seeded cut
 *   shots at 60 fps with motion blur (tracker fed directly, rest balls from the scene truth);
 * - end to end through LiveSession: a still table gives one `initial` snapshot, a shot gives
 *   MOVING → SETTLING → one `shot` snapshot with the right pocketed set and tracking attached;
 * - camera bumped: blank frames at rest flag `bumped` and pause snapshots.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { LiveSession } from '../../src/vision/live/liveSession.ts';
import { buildLowResMasks, LOW_RES_PX_PER_MM, LowResImager } from '../../src/vision/live/lowres.ts';
import { median3 } from '../../src/vision/live/median.ts';
import type { LiveFrameResult, MotionState } from '../../src/vision/live/types.ts';
import { hfovDeg } from '../../src/vision/rectify/cameraModel.ts';
import { VisionSession } from '../../src/vision/session.ts';
import { analyzeShot } from '../../src/vision/track/analyze.ts';
import { ShotTracker } from '../../src/vision/track/tracker.ts';
import { formatTable, mergeMetrics, percentile } from './metrics.ts';
import { MotionRenderer, planCutShot, type MotionFrame, type MotionShot } from './motion.ts';
import { loadCv } from './testkit.ts';

const metrics: Record<string, unknown> = {};
afterAll(() => mergeMetrics('liveTracking', metrics));

const rgba = (f: MotionFrame) => ({ width: f.width, height: f.height, data: f.rgba });

function calibrated(shot: MotionShot, session: VisionSession, frames: readonly MotionFrame[]): void {
  session.configure({ table: shot.scene.table, layout: shot.scene.layout, hfovDeg: hfovDeg(shot.scene.camera.K) });
  let cal = null;
  for (const f of frames) cal = session.calibrateFrame(rgba(f), 0).calibration;
  if (!cal) throw new Error(`calibration failed for seed ${String(shot.scene.seed)}`);
  session.setCalibration(cal);
}

const angErrDeg = (a: number, b: number): number =>
  (Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * 180) / Math.PI;

describe('Phase 6 tracking on synthetic cut shots', () => {
  it('measures the object-ball direction and first contact', async () => {
    const cv = await loadCv();
    const n = Number(process.env['SYNTH_N_MOTION'] ?? 6);
    const rows: (string | number)[][] = [
      ['seed', 'table', 'cut°', 'speed', 'fc ok', 'dir err°', 'aim°', 'truth aim°', 'pocket ok', 'ms/frame'],
    ];
    const dirErrs: number[] = [];
    const frameMs: number[] = [];
    let fcOk = 0;
    let signOk = 0;
    let pocketOk = 0;
    let measured = 0;
    for (let i = 0; i < n; i++) {
      const seed = 101 + i;
      const shot = planCutShot(seed);
      const r = new MotionRenderer(shot);
      const session = new VisionSession(cv);
      const pre = [-3, -2, -1].map((k) => r.frame(k));
      calibrated(shot, session, pre);
      const rect = session.rectifier(LOW_RES_PX_PER_MM);
      const masks = buildLowResMasks(rect.geometry, shot.scene.table, session.silhouetteGrid);
      const im = new LowResImager(cv);
      try {
        const rest = im.process(median3(pre.map(rgba)), rect);
        const tracker = new ShotTracker({
          table: shot.scene.table,
          geometry: rect.geometry,
          masks,
          silhouette: session.silhouetteGrid,
          restBalls: shot.scene.balls.map((b) => ({ id: b.id, x: b.x, y: b.y })),
          restRgba: rest.rgba,
        });
        const frames = Math.ceil(((shot.truth.contactTime ?? 0) + 0.7) * 60);
        let ms = 0;
        for (let k = 0; k < frames; k++) {
          const f = r.frame(k);
          const t0 = performance.now();
          tracker.step(im.process(rgba(f), rect).rgba, f.t);
          ms += performance.now() - t0;
        }
        frameMs.push(ms / frames);
        const a = analyzeShot(tracker.trackData(), shot.scene.table, frames);
        const fc = a.firstContactBallId === shot.truth.firstContactId;
        if (fc) fcOk++;
        const err = a.aim ? angErrDeg(a.aim.directionRad, shot.truth.objectDirRad) : NaN;
        if (a.aim) {
          measured++;
          dirErrs.push(err);
          if (a.aim.inferredPocketId === shot.truth.targetPocket) pocketOk++;
          if (Math.sign(a.aim.aimErrorDeg) === Math.sign(shot.truth.aimErrorDeg) || Math.abs(shot.truth.aimErrorDeg) < 0.5) signOk++;
        }
        rows.push([
          seed,
          shot.scene.table.size,
          (shot.truth.cutAngleRad * 180) / Math.PI,
          shot.truth.cueSpeed,
          fc ? 'yes' : 'NO',
          a.aim ? err : '-',
          a.aim ? a.aim.aimErrorDeg : '-',
          shot.truth.aimErrorDeg,
          a.aim?.inferredPocketId === shot.truth.targetPocket ? 'yes' : 'no',
          ms / frames,
        ]);
      } finally {
        im.delete();
        session.dispose();
      }
    }
    const summary = {
      shots: n,
      measured,
      dirErrMedianDeg: percentile(dirErrs, 0.5),
      dirErrP90Deg: percentile(dirErrs, 0.9),
      firstContactAccuracy: fcOk / n,
      inferredPocketAccuracy: measured > 0 ? pocketOk / measured : 0,
      aimSignAgreement: measured > 0 ? signOk / measured : 0,
      trackMsPerFrameMedian: percentile(frameMs, 0.5),
    };
    metrics['tracking'] = summary;
    console.log(`\n[Phase 6 tracking]\n${formatTable(rows)}\n${JSON.stringify(summary)}`);
    expect(measured).toBeGreaterThanOrEqual(Math.ceil(0.8 * n));
    expect(summary.dirErrMedianDeg).toBeLessThan(1);
    expect(summary.dirErrP90Deg).toBeLessThan(1.5);
    expect(summary.firstContactAccuracy).toBeGreaterThanOrEqual(0.95);
  }, 150_000);
});

describe('LiveSession end to end', () => {
  it('still table → initial; shot → moving, settling, one shot snapshot; blank frames → bumped', async () => {
    const cv = await loadCv();
    const fps = 15;
    const shot = planCutShot(1, { width: 1280, height: 720, speed: [900, 1500] });
    const r = new MotionRenderer(shot, { fps, subSamples: 3 });
    const vision = new VisionSession(cv);
    const preN = Math.ceil(1.6 * fps);
    const pre: MotionFrame[] = [];
    for (let k = -preN; k < 0; k++) pre.push(r.frame(k));
    calibrated(shot, vision, pre.slice(0, 3));
    const live = new LiveSession(cv, vision, { settleMs: 800, prior: null, offTable: [] });
    const T0 = 10_000;
    const results: { t: number; res: LiveFrameResult }[] = [];
    const feed = (f: MotionFrame): LiveFrameResult => {
      const res = live.frame(rgba(f), T0 + f.t * 1000);
      results.push({ t: f.t, res });
      return res;
    };
    try {
      for (const f of pre) feed(f);
      const endK = Math.ceil((shot.truth.endTime + 1.3) * fps);
      for (let k = 0; k < endK; k++) feed(r.frame(k));
      const snaps = results.filter((x) => x.res.snapshot !== null);
      const kinds = snaps.map((x) => x.res.snapshot?.kind);
      const states = new Set<MotionState>(results.map((x) => x.res.state));
      const shotSnap = snaps.find((x) => x.res.snapshot?.kind === 'shot')?.res.snapshot ?? null;
      const before = new Set(shot.scene.balls.map((b) => b.id));
      const after = new Set(shotSnap?.table.balls.map((b) => b.id) ?? []);
      const pocketed = [...before].filter((id) => !after.has(id)).sort((a, b) => a - b);
      const frameMs = results.filter((x) => x.res.snapshot === null).map((x) => x.res.timings.frameMs);
      const snapMs = snaps.map((x) => x.res.timings.snapshotMs ?? 0);

      // Camera bumped: blank frames for 6 s at 2 fps.
      const tEnd = (results.at(-1)?.t ?? 0) + 0.5;
      const blank = new Uint8ClampedArray(shot.scene.camera.K.width * shot.scene.camera.K.height * 4).fill(20);
      let bumped = false;
      let bumpedSnap = false;
      for (let k = 0; k < 12; k++) {
        const res = live.frame(
          { width: shot.scene.camera.K.width, height: shot.scene.camera.K.height, data: blank },
          T0 + (tEnd + k * 0.5) * 1000,
        );
        bumped ||= res.bumped;
        if (bumped && res.snapshot) bumpedSnap = true;
      }
      const e2e = {
        snapshots: kinds,
        statesSeen: [...states],
        pocketed,
        truthPocketed: [...shot.truth.pocketed].sort((a, b) => a - b),
        firstContact: shotSnap?.tracking?.firstContactBallId ?? null,
        aimDirErrDeg: shotSnap?.tracking?.aim ? angErrDeg(shotSnap.tracking.aim.directionRad, shot.truth.objectDirRad) : null,
        frameMsMedian: percentile(frameMs, 0.5),
        frameMsP90: percentile(frameMs, 0.9),
        snapshotMs: snapMs,
        bumped,
      };
      metrics['endToEnd'] = e2e;
      console.log(`\n[LiveSession end to end]\n${JSON.stringify(e2e)}`);
      expect(kinds).toEqual(['initial', 'shot']);
      expect(states.has('moving') && states.has('settling') && states.has('atRest')).toBe(true);
      expect(pocketed).toEqual(e2e.truthPocketed);
      expect(shotSnap?.tracking?.firstContactBallId).toBe(shot.truth.objectId);
      expect(e2e.aimDirErrDeg).not.toBeNull();
      expect(e2e.aimDirErrDeg ?? 99).toBeLessThan(1);
      expect(bumped).toBe(true);
      expect(bumpedSnap).toBe(false);
    } finally {
      live.dispose();
      vision.dispose();
    }
  }, 150_000);
});
