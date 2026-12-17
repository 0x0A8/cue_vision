/**
 * Fit the identification model (src/vision/identify/id-model.json) on synthetic frames.
 *
 *   node tools/synth/fit-id-model.ts [scenesPerView=40]
 *
 * Renders seeded overhead + angled scenes (seeds disjoint from the test seeds), calibrates,
 * runs the real snapshot pipeline, matches detections to the render truth and fits:
 * Beta densities (method of moments) of the pattern fractions per ball type, and von Mises hue
 * + Gaussian L* / chroma per colour group. Assignment constants are kept from the current file.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ballColorGroup, ballKind, type BallId, type BallKind } from '../../src/engine/types.ts';
import {
  createDetectorState,
  detectSnapshotWithDiagnostics,
  disposeDetectorState,
} from '../../src/vision/detect/index.ts';
import type { BallFeatures } from '../../src/vision/identify/features.ts';
import {
  COLOUR_GROUPS,
  ID_MODEL,
  colourLogLik,
  idLogLikelihoods,
  type BetaParams,
  type ColourGroup,
  type ColourModel,
  type IdModel,
  type PatternModel,
} from '../../src/vision/identify/model.ts';
import { cameraCentre } from '../../src/vision/rectify/cameraModel.ts';
import { buildSilhouetteGrid } from '../../src/vision/rectify/silhouette.ts';
import { VisionSession } from '../../src/vision/session.ts';
import { randomScene } from './scene.ts';
import { calibrateScene, loadCv } from './testkit.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../src/vision/identify/id-model.json');
const perView = Number(process.argv[2] ?? 40);

interface Sample {
  readonly id: BallId;
  readonly f: BallFeatures;
}

function betaFit(xs: readonly number[]): BetaParams {
  const v = xs.map((x) => Math.min(0.99, Math.max(0.01, x)));
  const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  const s2 = Math.max(0.002, v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1));
  const k = Math.max(1, (m * (1 - m)) / s2 - 1);
  return { a: Math.max(0.3, m * k), b: Math.max(0.3, (1 - m) * k) };
}

function meanSd(xs: readonly number[], floor: number): [number, number] {
  const m = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
  return [m, Math.max(floor, sd)];
}

async function main(): Promise<void> {
  const cv = await loadCv();
  const session = new VisionSession(cv);
  const samples: Sample[] = [];
  for (const [kind, seed0] of [['overhead', 9000], ['angled', 9500]] as const) {
    for (let k = 0; k < perView; k++) {
      const scene = randomScene(seed0 + k, kind, { occluderChance: 0.2 });
      const { frame, result } = calibrateScene(session, scene, 4, kind === 'angled' ? { k1Sigma: 0.03 } : {});
      const cal = result.calibration;
      if (!cal) continue;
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
        for (const b of frame.truth.balls) {
          if (!b.visible || b.visibleFraction < 0.9) continue;
          const i = res.balls.findIndex((d) => Math.hypot(d.x - b.x, d.y - b.y) < 12);
          const f = diagnostics.features[i];
          if (i >= 0 && f && f.n > 0) samples.push({ id: b.id, f });
        }
      } finally {
        disposeDetectorState(state);
      }
    }
    console.log(`${kind}: ${samples.length} samples so far`);
  }
  session.dispose();

  const kinds: BallKind[] = ['cue', 'solid', 'stripe', 'eight'];
  const pattern = {} as Record<BallKind, PatternModel>;
  for (const kd of kinds) {
    const s = samples.filter((x) => ballKind(x.id) === kd);
    pattern[kd] = {
      fWhite: betaFit(s.map((x) => x.f.fWhite)),
      fBlack: betaFit(s.map((x) => x.f.fBlack)),
      fColoredAnnulus: betaFit(s.map((x) => x.f.fColoredAnnulus)),
    };
  }
  const colour = {} as Record<ColourGroup, ColourModel>;
  for (const g of COLOUR_GROUPS) {
    const s = samples.filter((x) => ballColorGroup(x.id) === g && x.f.nColored >= ID_MODEL.colourMinSamples);
    let c = 0;
    let sn = 0;
    for (const x of s) {
      c += Math.cos(x.f.hue);
      sn += Math.sin(x.f.hue);
    }
    const rbar = Math.hypot(c, sn) / Math.max(1, s.length);
    const kappa = Math.min(60, Math.max(2, (rbar * (2 - rbar * rbar)) / Math.max(1e-3, 1 - rbar * rbar)));
    const [lMean, lSigma] = meanSd(s.map((x) => x.f.lightness), 4);
    const [cMean, cSigma] = meanSd(s.map((x) => x.f.chroma), 5);
    colour[g] = { hue: Math.atan2(sn, c), kappa, lMean, lSigma, cMean, cSigma };
  }
  const own: number[] = [];
  for (const x of samples) {
    const g = ballColorGroup(x.id);
    if (g === 'white' || g === 'black' || x.f.nColored < ID_MODEL.colourMinSamples) continue;
    own.push(colourLogLik(x.f, colour[g]));
  }
  own.sort((a, b) => a - b);
  const model: IdModel = {
    ...ID_MODEL,
    pattern,
    colour,
    neutralColourLogLik: own[Math.floor(own.length / 2)] ?? ID_MODEL.neutralColourLogLik,
  };
  // Per-ball argmax accuracy on the fit set (the assignment adds the joint constraint).
  let ok = 0;
  for (const x of samples) {
    const ll = idLogLikelihoods(x.f, model);
    let best = 0;
    for (let id = 1; id < 16; id++) if ((ll[id] as number) > (ll[best] as number)) best = id;
    if (best === x.id) ok++;
  }
  console.log(`samples ${samples.length}, per-ball argmax accuracy ${(ok / Math.max(1, samples.length)).toFixed(3)}`);
  const round = (_k: string, v: unknown): unknown => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
  writeFileSync(OUT, `${JSON.stringify(model, round, 2)}\n`);
  console.log(`wrote ${OUT}`);
  process.exit(0);
}

void main();
