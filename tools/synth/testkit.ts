/** Helpers shared by the synthetic vision tests: OpenCV loading and frame → calibration. */
import { createRequire } from 'node:module';
import { whenCvReady } from '../../src/vision/cv/ready.ts';
import type { CvModule } from '../../src/vision/cv/types.ts';
import type { CalibrationResult } from '../../src/vision/session.ts';
import { VisionSession } from '../../src/vision/session.ts';
import {
  hfovDeg,
  pixelToPlane,
  project,
  v3,
  type Intrinsics,
  type Pose,
} from '../../src/vision/rectify/cameraModel.ts';
import { renderScene, repost, type SynthFrame } from './render.ts';
import type { SynthScene } from './scene.ts';

let cvPromise: Promise<CvModule> | null = null;

export function loadCv(): Promise<CvModule> {
  if (!cvPromise) {
    const require = createRequire(import.meta.url);
    cvPromise = whenCvReady(require('@techstark/opencv-js'));
  }
  return cvPromise;
}

export interface CalibratedScene {
  readonly frame: SynthFrame;
  readonly result: CalibrationResult;
  readonly renderMs: number;
}

/**
 * Render a scene once and feed `frames` noisy captures of it (fresh sensor noise per frame)
 * through the session's calibration, like holding the phone still on the Calibrate screen.
 */
export function calibrateScene(
  session: VisionSession,
  scene: SynthScene,
  frames: number,
  lens: { hfovDeg?: number; k1Prior?: number; fSigmaRel?: number; k1Sigma?: number } = {},
): CalibratedScene {
  const f0 = renderScene(scene, { keepLinear: true });
  session.configure({
    table: scene.table,
    layout: scene.layout,
    hfovDeg: lens.hfovDeg ?? hfovDeg(scene.camera.K),
    ...(lens.k1Prior !== undefined ? { k1Prior: lens.k1Prior } : {}),
    ...(lens.fSigmaRel !== undefined ? { fSigmaRel: lens.fSigmaRel } : {}),
    ...(lens.k1Sigma !== undefined ? { k1Sigma: lens.k1Sigma } : {}),
  });
  let result: CalibrationResult | null = null;
  for (let i = 0; i < frames; i++) {
    const f = i === 0 ? f0 : repost(scene, f0, (scene.seed ?? 0) * 100 + i);
    result = session.calibrateFrame({ width: f.width, height: f.height, data: f.rgba }, 0);
  }
  if (!result) throw new Error('no frames');
  return { frame: f0, result, renderMs: f0.renderMs };
}

/**
 * Ball-plane error: table points on z = R (a grid over the playing surface) imaged with the
 * true camera, back-projected through the recovered one. Returns RMS and max, mm.
 */
export function ballPlaneError(
  truthK: Intrinsics,
  truthPose: Pose,
  K: Intrinsics,
  pose: Pose,
  length: number,
  width: number,
  R: number,
): { rms: number; max: number } {
  let sq = 0;
  let n = 0;
  let max = 0;
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 5; j++) {
      const X = v3(-length / 2 + (length * i) / 10, -width / 2 + (width * j) / 5, R);
      const p = project(truthK, truthPose, X);
      if (!p || p.u < 0 || p.v < 0 || p.u > truthK.width - 1 || p.v > truthK.height - 1) continue;
      const q = pixelToPlane(K, pose, p.u, p.v, R);
      const e = q ? Math.hypot(q.x - X.x, q.y - X.y) : 1e6;
      sq += e * e;
      n++;
      max = Math.max(max, e);
    }
  }
  return { rms: Math.sqrt(sq / Math.max(1, n)), max };
}
