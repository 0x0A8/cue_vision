# Cue Vision: Implementation plan

Companion to [SPEC.md](./SPEC.md). Each phase ships as one PR with a Vercel preview, and the work stops for phone testing before merge.

---

## A. Workflow (adapted to this environment)

The brief's workflow assumes a local machine with `gh` porcelain and the Vercel CLI. This session runs in a cloud container, which differs in four ways:

| Brief says | Reality here | Adaptation |
|---|---|---|
| `gh repo create cue-vision --private` | The repo **already exists**: `github.com/0x0A8/cue_vision`, **public**, default branch `main`, no commits yet | Keep the repo. **Your call:** make it private (I can do it via `gh api -X PATCH repos/0x0A8/cue_vision -F private=true`) or leave it public. |
| `gh pr create`, `gh pr checks --watch`, `gh pr merge` | Only `gh api` (REST) works | PR: `gh api repos/0x0A8/cue_vision/pulls -f head=… -f base=main -f title=… -f body=…`. Checks: `…/commits/{sha}/check-runs` + `…/commits/{sha}/statuses`. Preview URL: `…/deployments?sha={sha}` → `statuses[].environment_url` (posted by Vercel). Merge: `PUT …/pulls/{n}/merge merge_method=squash`, then `DELETE …/git/refs/heads/{branch}`. I subscribe to PR activity, so CI and Vercel events wake me instead of polling. |
| `vercel link` + `vercel git connect` | No Vercel CLI login or token in this container, and the Vercel connector is not authorised | **One-time manual step for you** (≈1 min): vercel.com → Add New → Project → Import `0x0A8/cue_vision` → Framework preset **Vite**, output `dist` → Deploy. After that, the Git integration builds every push (PR branches → preview, `main` → production), and I read the URLs from GitHub deployment statuses. Alternatively, authorise the Vercel connector and I can do the linking. |
| Branch `phase-N-<name>` from `main` | This session's default branch is `claude/modest-goodall-41kdkz`, and `main` has no commits yet | Your brief explicitly asks for `phase-N-*` branches, so I'll use them. `main` needs a root commit first: I'll push the docs (SPEC, PLAN, CLAUDE.md, README stub, `.gitignore`) as the initial commit on `main`, then branch `phase-0-scaffold` from it. Needs your OK (a direct push to `main`, once). |

**Per-phase loop:**
1. Branch from `main`, then implement in small commits.
2. Run `npm run typecheck && npm run lint && npm test && npm run test:vision`.
3. Push and open the PR. The PR body lists what changed, test output incl. synth metrics, and a "How to verify on phone" checklist.
4. Wait for CI and the Vercel preview, and write the preview URL into the PR body and `docs/PROGRESS.md`.
5. **Stop and hand you the URL.** On "merge": squash-merge, delete the branch, confirm the production deployment, and report the production URL.

**Living docs:** `docs/PROGRESS.md` (phase log, preview/prod URLs, metrics) and `docs/TODO.md` (every stub or deferral, with the phase that resolves it). CI fails if the source tree contains `TODO(stub)` without a matching TODO.md entry.

---

## B. Repository layout (end state)

```
.github/workflows/ci.yml
.nvmrc                         # 24
CLAUDE.md  README.md  vercel.json  vite.config.ts  vitest.config.ts  eslint.config.js
tsconfig.json  tsconfig.app.json  tsconfig.engine.json  tsconfig.worker.json  tsconfig.node.json
public/
  vendor/opencv/opencv-5.0.0-r1.js     # copied from node_modules by scripts/vendor-opencv.mjs (postinstall)
  icons/…  markers/aruco-4x4-50-{0..3}.svg
scripts/vendor-opencv.mjs  scripts/check-stubs.mjs  scripts/gen-markers.mjs
src/
  engine/
    geometry/   vec2.ts  segment.ts  sweptCircle.ts  angles.ts
    table/      spec.ts  pockets.ts  cushions.ts  presets.ts
    make/       ghost.ts  window.ts  probability.ts  pathCheck.ts
    physics/    types.ts  ballMotion.ts  strike.ts  collision.ts  cushion.ts  liteModel.ts
    recommend/  options.ts  recommender.ts  ballInHand.ts  reasoning.ts
    stats/      potPct.ts  shape.ts  aimError.ts  runout.ts  sellout.ts  breakSpread.ts  winRate.ts
                clusters.ts  filters.ts  headToHead.ts  wilson.ts  sigma.ts  index.ts
    types.ts  index.ts
  game/
    rules/      config.ts  eightBall.ts  solo.ts
    session/    formats.ts  rotation.ts  doubles.ts  breakRule.ts
    shot/       infer.ts  corrections.ts
    replay.ts   rackState.ts  types.ts  index.ts
  vision/
    protocol.ts  client.ts  worker.ts  cvLoader.ts  matPool.ts
    calib/      markers.ts  intrinsics.ts  pose.ts  refine.ts (LM)  health.ts  reverify.ts
    rectify/    cameraModel.ts  lut.ts  silhouette.ts
    detect/     clothModel.ts  foreground.ts  components.ts  circles.ts  refine.ts  occluder.ts
    identify/   features.ts  models.ts  assign.ts (Hungarian)  temporal.ts
    motion/     energy.ts  restFsm.ts  shotClassifier.ts
    track/      (phase 6) blobs.ts  kalman.ts  firstContact.ts  direction.ts
  data/         db.ts  repos/{players,sessions,games,shots,calibrations,settings}.ts  backup.ts
  ui/
    app/ App.tsx  routes.tsx  stores/{session,live,settings,vision}.ts
    theme/ tokens.css  global.css  fonts.ts
    table/ TableSvg.tsx  Ball.tsx  Pocket.tsx  Overlays.tsx  Heatmap.tsx  useSpring.ts
    camera/ useCamera.ts  frameSource.ts  wakeLock.ts
    screens/ Home  NewSession  Calibrate  Live  Sim  Review  Stats  Players  Settings  Markers
    components/ SidePanel  NowShooting  RecTabs  CorrectSheet  NextRackCard  StatCard  Sparkline  InfoSheet …
tools/synth/
  render/  raytracer.ts  scene.ts  ballTexture.ts  camera.ts  post.ts  rng.ts
  layouts.ts  motion.ts  cli.ts
  tests/   detection.synth.test.ts  calibration.synth.test.ts  motion.synth.test.ts
docs/ SPEC.md  PLAN.md  PROGRESS.md  TODO.md
```

**Boundary enforcement:**
- `eslint-plugin-boundaries` element types engine / game / vision / data / ui / synth, with the allowed edges from SPEC §3.
- `tsconfig.engine.json` covers `src/engine` + `src/game` with `lib: ["ES2023"]` (no DOM), so `document` or `window` fails typecheck.
- `npm run typecheck` runs `tsc -b` over all projects.

---

## C. Phases

### Phase 0: Scaffold, infra, design system, table renderer (`phase-0-scaffold`)

**Build:**
- Vite + React + TS strict; Zustand, Dexie, Recharts, react-router installed; ESLint (flat, typescript-eslint, boundaries, react-hooks) + Prettier; Vitest + coverage thresholds (engine 100%, configured now so it bites from Phase 1).
- `CLAUDE.md` (boundaries, commands, branch/PR workflow, conventions: no stubs without TODO.md, mm units, no DOM in engine/game, Mats freed).
- `.gitignore`, `.nvmrc` (24), `engines`.
- `vercel.json` (cache headers, wasm type, SPA rewrite, no COOP/COEP).
- `vite-plugin-pwa`: manifest, generated icons, precache shell + OpenCV vendor file (vendored now so the SW precache and cache headers are tested from the first preview).
- `@vitejs/plugin-basic-ssl`, with an `npm run dev:https` script (`vite --host`).
- `ci.yml` on pull_request:
  - `actions/setup-node` with `node-version-file: .nvmrc`, `cache: npm`, then `npm ci`.
  - Then typecheck, lint, check-stubs, `vitest run --coverage`, `npm run test:vision` (initially a smoke test that OpenCV loads in Node and ArUco detects a generated marker), `npm run build`.
- Design system: tokens, fonts (self-hosted), base components (Panel, StatTile, Pill, Button, Sheet).
- `TableSvg`: cloth texture, rails, diamonds, pockets, glossy balls with stripes + numbers, overlay layer (aim line, ghost, dashed path, pocket glow) driven by static demo props. Home screen + a landscape "rotate" overlay.
- Engine seed: `table/spec.ts` + `presets.ts` + `pockets.ts` (needed by the renderer), already 100% tested.

**Tests:** table presets/pocket geometry; renderer snapshot of ball variants; OpenCV Node smoke test.

**Phone check:**
- Open the preview, add to the home screen, confirm it launches standalone in landscape with the felt table rendered.
- Airplane mode, then relaunch: the app still loads, including the OpenCV file (Settings → About shows "Vision engine cached ✓").

### Phase 1: Engine + Sim Mode (`phase-1-engine-sim`)

**Build:**
- `engine/geometry`, `make/*` (ghost, path checks, windows, P(make) with σ floor), `physics/*` (sliding→rolling analytic model, strike tip solver, collision, cushion events, scratch, kiss), `recommend/*` (options, robustness sampling, scoring, reasoning text, ball-in-hand grid search, break card).
- Settings store: table size, pocket widths, σ (single "sim player" for now), γ.
- Sim Mode screen:
  - Drag-and-drop balls (pointer events, mm-space hit testing, snapping out of overlaps).
  - Drop on a pocket to pocket a ball; a tray to restore.
  - Live top-3 recommendations recomputed on every drag (debounced to animation frames).
  - Best / Alt 1 / Alt 2 tabs; side panel with P(make), tip icon, speed, reasoning; rack presets (break rack, random spread, drills).
  - "Play shot" executes the recommendation stochastically.
  - Group selector (open / solids / stripes / on the 8) until game logic lands in Phase 4.

**Tests (engine 100% coverage):**
- Straight-in is the maximum; monotone in φ, D_c, D_o (parameter sweeps and seeded property tests); blocked paths give 0; φ > 80° and ψ beyond cutoff give 0.
- Physics: tangent line, 30° rule (30° ± 4° for φ 15-45°, peak 33.7°), straight draw reverses, spin decay with distance, cushion angles, scratch detection.
- Recommender: legality property test over 1,000 random racks × group states; deterministic ordering.
- Performance guard: recommend() on a full rack in < 30 ms in Node.

**Phone check:**
- Drag balls with a finger: lines update smoothly.
- A straight-in shot shows a high P; blocking a path drops it to 0.
- Draw on a straight shot shows the cue path coming back; "Play shot" animates.

### Phase 2: Synth generator + calibration (`phase-2-synth-calibration`)

**Build:**
- `tools/synth` ray tracer: scene (cloth, rails, markers at h_m, 16 textured spheres, lights, shadows), camera model incl. k₁, post-processing, seeded layouts, CLI + in-memory API.
- Vision worker plumbing: classic worker, `cvLoader` (`importScripts` of the vendored build, with an init-time report), message protocol, Mat pool.
- `calib/*`: ArUco detection, initial intrinsics per lens, IPPE on centres, rotation disambiguation, 16-corner refinement, LM refinement of f + k₁ with priors, health checks, persistence.
- `rectify/*`: the camera model shared with synth (same projection code, a single source of truth in `src/vision/rectify/cameraModel.ts`), LUT builder for the z = R plane, `cv.remap` path, silhouette-bias grid.
- Calibrate screen: camera picker (lens labels), live overlay of markers + reprojected table outline, health checklist, rectified preview toggle, placement guide.
- Printable markers page (`/markers`): true-scale SVGs generated by `scripts/gen-markers.mjs` from OpenCV `generateImageMarker`, 100 mm check bar, per-card alignment ticks (centre over the first diamond), placement diagram in words + picture.

**Tests:**
- Synth calibration: reprojection RMS < 1 px; pose position error < 20 mm; projecting known table points to rectified pixels gives < 1.5 mm error, overhead and angled, with and without k₁; the swapped-marker case is detected.
- Camera-model round-trip unit tests.

**Phone check:**
- Print the page and measure the 100 mm bar.
- Place the markers on the first diamonds, open Calibrate: 4/4 markers, green checklist, the reprojected outline sits on the cushions, and the rectified preview looks top-down.
- Bump the phone: you get the "re-calibrated" toast.

### Phase 3: Detection + ID + tracking + correction UI (`phase-3-detection-id`)

**Build:**
- `detect/*`: cloth model + shadow rule, foreground, components, occluder logic, Hough + distance-transform candidates, circle refine, validation.
- `identify/*`: patch features (specular removal, cue-ball white balance), Beta/Gaussian models fitted from synth (fit script committed, parameters as JSON), Hungarian assignment with temporal cost and unknown columns, confidence margins, re-rack full re-ID.
- Live screen v1 (camera-driven table, no game rules yet): rest snapshots update the table with the glide animation, "?" halos, camera PiP with detection overlay.
- Correct sheet v1: change ID / swap, add/remove ball, pocketed toggle.

**Tests:**
- `test:vision` renders ≥ 60 overhead + ≥ 60 angled frames across cloth colours (green, blue, red, grey), lighting, noise, blur and occlusion levels, and runs the real pipeline.
- Asserts median position error < 5 mm, ID accuracy ≥ 97% overhead and ≥ 90% angled, and occluded-frame detection recall ≥ 95%. Prints a metrics table and writes `metrics.json`.
- Unit tests for Hungarian (vs brute force on random small matrices), temporal ID keeping, and the confidence mapping.

**Phone check:**
- Set up a real rack, then scatter balls: positions and numbers on screen match the table.
- Wave a hand over the table: the OCCLUDED pill shows and no update happens.
- Fix a deliberately wrong ID via Correct.

### Phase 4: Players, sessions, rest detection, game state machine, persistence (`phase-4-game-flow`)

**Build:**
- Dexie schema v1 + repositories; Players screen (create, rename, colour, σ, archive, merge with reference rewrite).
- New Session setup (1-8 players, format choice, inline new player, rotation rule, first breaker with random animation, break rule).
- `game/*`: rules config, `replayRack` reducer (break, open table, groups, 8-ball, scratch, ball in hand, loss cases, solo), formats (singles, doubles alternation, rotation winner-stays / round-robin queues, override), break-rule resolution, shooter pinning, corrections.
- `motion/*`: energy, rest FSM (AT_REST → MOVING → SETTLING → snapshot), no-change filter, shot-vs-placement classifier.
- Live screen v2: "Now shooting" badge, shooter-tinted aim line, standings, Next rack card (the only tap), Correct sheet v2 (shooter, foul toggle, not-a-shot), ball-in-hand placement suggestion.
- Sim Mode runs the same session setup + reducer. Resume an interrupted session after reload. Wake lock. `storage.persist()`.

**Tests:**
- Fixture racks (JSON, in `src/game/__fixtures__`) for singles, doubles (teammate alternation across racks), rotation (both queue rules, override), each break rule × format, every loss path, 8 on the break variants, ball in hand, solo.
- Correction replay: changing a shooter moves that shot's derived attribution and re-derives later shooters.
- Rest-FSM tests on synthetic energy traces (practice strokes, bystander occlusion, real shot, placement).
- Dexie repo tests via `fake-indexeddb`.

**Phone check:**
- Create 2 players and play a short rack without touching the phone: turns switch on misses, a scratch gives ball in hand, the win is recorded.
- Kill the app and relaunch: the session resumes.
- A 4-player doubles setup shows the correct shooter sequence.

### Phase 5: Stats, dashboard, review, polish (`phase-5-stats-review`)

**Build:**
- `engine/stats/*`: Pot %, shape quality, run-out conversion (cluster rule), sell-out, break spread, win rate (all splits), filters, head-to-head, Wilson intervals, sample-size gating; aim error is a stub card ("needs motion tracking"), listed in TODO.md.
- Stats dashboard: filter bar (player, session, date range, opponent, format), seven StatCards with Recharts sparklines, info sheets, n= with grey-out, shape heatmap on the table SVG, head-to-head.
- Live side panel with real stats.
- Review: rack list, timeline scrubber with animated before→after replay, per-shot metrics, Correct from Review.
- Export/import backup. Animation polish (pocket sink, tray), reduced-motion, empty states, copy review.

**Tests:**
- Fixture sessions (multi-format, multi-player) with hand-computed expected values for every stat and filter combination; head-to-head; a doubles attribution check.
- Grey-out thresholds.
- Playwright smoke test of Sim → shots → Stats.

**Phone check:**
- After a few racks, the Stats cards populate, filters change the numbers, head-to-head works, and the Review scrubber replays shots.
- Export a backup file, then import it.

### Phase 6: Motion tracking (`phase-6-motion-tracking`)

**Build:**
- 60 fps capture request with graceful fallback.
- High-rate low-res loop with frame skipping under load.
- `track/*`: moving-blob extraction vs the inpainted background, identity by origin, Kalman + Hungarian, motion-blur streak axes, rolling-shutter model, first-contact and first-object-ball detection, anchored direction fit, inferred pocket.
- Fouls: wrong ball first.
- ShotRecord Phase 6 fields; aim error stat live; σ auto-update (inverse-gamma prior, lock toggle); Players σ history chart.

**Tests:**
- Synth motion sequences (60 fps, sub-frame motion blur, rolling shutter, various speeds/cut angles): median aim-direction error < 1°, first-contact accuracy ≥ 95%.
- σ estimator converges on simulated players with known σ.
- Aim-error stat sign convention tests.

**Phone check:**
- Shoot 10 cut shots: an aim error appears per shot in Review, the wrong-ball-first foul is detected, and σ updates after enough shots.

---

## D. Test strategy summary
- **Pyramid:**
  - engine/game/stats: fast, pure, exhaustive (unit + seeded property tests, 100% engine coverage).
  - vision: synth-driven integration tests running the *same* worker modules in Node (OpenCV.js loads in Node in about 0.2 s).
  - UI: a few component tests + one Playwright smoke test against the built app.
- **Determinism:** every random generator is seeded; synth seeds are fixed in CI and printed on failure for replay (`npm run synth -- --seed 1234`).
- **Vision metrics as artefacts:** `metrics.json` is uploaded as a CI artefact and pasted into each PR body from Phase 3 on.
- **Runtime budget:** `npm test` < 30 s; `test:vision` < 4 min in CI (render count is tunable via `SYNTH_N`).
- **Real-world loop:** from Phase 3, the Calibrate/Live debug menu can save a frame + detections to IndexedDB, exportable as a file, so you can send me misreads to turn into regression fixtures (only if you choose to share them; nothing is uploaded automatically).

## E. Biggest risks, and where they get retired
1. ArUco/OpenCV in a worker on iOS Safari: retired in **Phase 0** (load smoke on the phone) and **Phase 2**.
2. Stripe/solid ID accuracy: **Phase 3**, measured by synth plus real captures; the joint-assignment design is the main bet.
3. Overhead height vs lens distortion: **Phase 2** (k₁ in the camera model + lens picker).
4. False shot triggers from people around the table: **Phase 4** (no-change filter, free-motion rule).
5. 30+ fps tracking on phones: **Phase 6** (low-res LUT, ROI, frame skipping).
