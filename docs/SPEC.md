# Cue Vision: Specification

Status: draft v1 (2026-12-17). This document refines the original product brief. Where it deviates from or tightens the brief, the change is called out with **Refinement:** and a reason.

---

## 0. Decisions at a glance

| Topic | Decision | Why |
|---|---|---|
| OpenCV build | `@techstark/opencv-js@5.0.0-release.1`, vendored to `public/vendor/opencv/opencv-5.0.0-r1.js` | Verified on 2026-12-17 in Node: `cv.aruco_ArucoDetector`, `getPredefinedDictionary(DICT_4X4_50)`, `generateImageMarker`, `solvePnP` (IPPE / IPPE_SQUARE / SQPNP), `remap`, `HoughCircles`, `fitEllipse`, `distanceTransform`, `connectedComponentsWithStats`, `calcOpticalFlowPyrLK` are all present; a generated marker ID 3 was detected with exact corners. **No js-aruco2 needed.** |
| WASM delivery | The build is `SINGLE_FILE=1` (WASM embedded as base64 in one 13 MB JS file, 3.7 MB gzip, smaller with Brotli). There is no separate `.wasm` file. | We still ship a `.wasm` Content-Type rule in `vercel.json` in case we switch builds. |
| Threads / SharedArrayBuffer | The build uses `USE_PTHREADS=0` and its parallel framework is `none`. **No COOP/COEP headers.** | COEP `require-corp` would also complicate future cross-origin assets for no benefit. |
| Missing in build | `calibrateCamera`, `findChessboardCorners`, `cornerSubPix`, `undistortPoints`, `phaseCorrelate`, `imencode` | Camera intrinsics are approximated, then refined by our own TS optimiser (§6.2). Optional checkerboard/ChArUco calibration goes in TODO (needs our own Zhang solver in TS). Undistortion is folded into our own remap LUT. |
| Worker format | Vision worker is a **classic** worker (Vite `worker.format: 'iife'`) and loads OpenCV with `importScripts()` | The UMD OpenCV bundle does not attach cleanly in module workers on Safari. |
| Coordinates | Table frame in **mm**, origin at the **centre** of the playing surface, x along the length (head end at −x), y across, z up from the cloth | Symmetric pocket and marker math. SVG `viewBox` uses the same mm units, so the engine maps 1:1 onto the UI. |
| Rectification plane | Rectify straight onto the **ball-centre plane z = R** with a precomputed remap LUT that includes lens distortion | Any pixel found in the rectified image is already the ray ∩ (z = R) intersection the brief asks for. One remap per frame does undistortion, perspective, and plane choice together. |
| Position physics | Analytic sliding→rolling ball model (exact for ideal balls, no side spin) instead of hand-tuned "30° rule" curves | It reproduces the tangent line (stun), the 30° rule (natural roll), and draw-back-along-the-line as limiting cases, and it accounts for spin decay over distance. Same cost class. |
| Game state | **Event-sourced**: the rack state is a pure fold over the shot log plus corrections | "Correct this" (wrong ID, missed pocket, wrong shooter) just edits one record and replays, so stats re-attribute automatically. |
| Routing / UI libs | `react-router` (library mode), CSS Modules + CSS custom properties, `@fontsource/barlow-condensed` + `@fontsource/barlow` (self-hosted so fonts work offline) | No Tailwind; the visual language is bespoke. |
| Boundaries | `eslint-plugin-boundaries` + separate `tsconfig` projects (engine/game compile **without DOM lib**) | Breaks the build if code imports in the wrong direction. |

---

## 1. Product

Cue Vision is an installable PWA. It watches a pool table through the phone camera, reconstructs ball positions, tracks 8-ball games and solo practice, recommends the best next shot, and keeps per-player stats. **During normal play the player never taps.** The only routine tap is one "Next rack" confirmation per rack.

### Goals
- Works in iPhone Safari (iOS 17+) and Android Chrome (latest two versions), in landscape.
- Fully offline after the first load. All data stays on the device.
- Infers shots, pocketed balls, scratches, turn changes and wins from rest-state snapshots, and later (Phase 6) from motion tracking.

### Non-goals (v1)
- Games other than 8-ball (9-ball, straight pool). The rules engine stays pluggable.
- Side spin (English), squirt, swerve, throw, jump and masse in the physics model.
- Reading ball numbers. Identity comes from colour + stripe/solid + temporal consistency.
- Cloud sync and multi-device sessions.

---

## 2. Platform and stack

- Vite + React 19 + TypeScript `strict` (+ `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- Zustand (UI/app state), Dexie 4 (IndexedDB), Recharts (dashboard charts), Vitest (+ `@vitest/coverage-v8`).
- OpenCV.js 5.0.0 (WASM, single file) inside a Web Worker.
- `vite-plugin-pwa` (Workbox `generateSW`), `@vitejs/plugin-basic-ssl` for local HTTPS.
- Node 24 LTS, pinned via `.nvmrc` and `engines`. Vercel uses the same major.
- Hosting: Vercel static build (preset Vite, output `dist`) through the Git integration.

---

## 3. Architecture

```
            ┌─────────────────────────── main thread ───────────────────────────┐
 camera ──► │ ui/camera: getUserMedia → <video> → requestVideoFrameCallback      │
            │   createImageBitmap(video[, crop/resize]) ──transfer──┐           │
            │                                                       ▼           │
            │  ui (React) ◄── zustand stores ◄── game (state machine) │          │
            │      ▲                 ▲                ▲               │          │
            │      │                 │ engine (pure)  │               │          │
            └──────┼─────────────────┼────────────────┼───────────────┼──────────┘
                   │ Dexie           │                │ VisionEvent   │ VisionCommand
                   ▼                 │                │               ▼
              IndexedDB              │      ┌──────── vision worker (classic) ────────┐
                                     │      │ OpenCV.js · calibration · LUT remap ·   │
                                     └──────┤ detection · ID · tracking · motion FSM  │
                                            └──────────────────────────────────────────┘
```

### Folder boundaries (enforced)

| Folder | May import | Must not import | Environment |
|---|---|---|---|
| `src/engine/` | nothing outside itself | DOM, React, Dexie, OpenCV, other `src/*` | pure TS, `lib: ES2023` (no DOM) |
| `src/game/` | `engine` | `ui`, `vision`, DOM | pure TS (no DOM) |
| `src/vision/` | `engine` (types + geometry) | `ui`, `game`, React | worker (`WebWorker` lib) + OpenCV |
| `src/data/` | `engine`, `game` (types) | `ui`, `vision` | Dexie repositories |
| `src/ui/` | everything above | — | DOM/React |
| `tools/synth/` | `engine`, `vision` (tests only) | `ui` | Node |

`src/vision/protocol.ts` is the only module the UI imports from `vision`. It holds the message types (structured-clone-safe plain data), plus a tiny client wrapper.

### Key engine interfaces (replaceable models)

```ts
interface PhysicsModel {            // physics-lite today; a pooltool-style port later
  strikeCueBall(input: StrikeInput, table: TableSpec, obstacles: BallState[]): CueTrajectory;
  objectBallReach(speedAfterContact: number, distance: number, table: TableSpec): boolean;
}
interface MakeModel {
  evaluate(shot: ShotGeometry, table: TableSpec, sigmaAimRad: number): MakeEval;
}
interface Recommender {
  recommend(state: TableState, ctx: RecommendContext): Recommendation[]; // top-N, sorted
}
```

The recommender only ever talks to `PhysicsModel` and `MakeModel`, so swapping in a full simulator means writing one new module.

---

## 4. Table model

### 4.1 Sizes (playing surface between cushion noses)

| Size | L × W (mm) |
|---|---|
| 7 ft | 1981 × 991 |
| 8 ft | 2235 × 1118 |
| 9 ft | 2540 × 1270 |
| custom | user-entered |

- Ball diameter D = 57.15 mm, R = 28.575 mm.
- Cushion nose height default 36 mm. Rail-top (marker plane) height `h_m` default 38 mm. Both are configurable.
- Head string at x = −L/4, foot spot at (+L/4, 0). The head end is where the break happens.

### 4.2 Pockets

Each pocket is defined by two **jaw points** (where the cushion nose meets the pocket facing), the mouth centre M, and the inward normal n̂ (pointing into the table).

- Corner, mouth width m_c (default 114 mm): jaws at a = m_c/√2 from the corner along each cushion line. n̂ points along the diagonal.
- Side, mouth width m_s (default 127 mm): jaws at x = ±m_s/2 on the long cushion line. n̂ points across the table.
- Pocket capture: a ball is pocketed when its centre crosses the mouth line by more than R·0.5 (used by the sim and scratch detection).

### 4.3 Cushions
Four cushion segments between jaws (6 segments total, since the side pockets split the long cushions). The ball-centre reflection lines are inset by R. Restitution e_c = 0.75 (configurable), tangential retention 0.90.

### 4.4 `TableState`

```ts
type BallId = 0 | 1 | 2 | ... | 15;           // 0 = cue ball
interface BallObs { id: BallId; x: number; y: number; confidence: number /*0..1*/ }
interface TableState { balls: BallObs[]; capturedAt: number; occluded: boolean }
interface TableSpec { size: TableSizeId; length: number; width: number; ballRadius: number;
  pockets: PocketSpec[]; cushion: { restitution: number; tangential: number; noseHeight: number };
  cloth: { muSlide: number; muRoll: number; colorHex: string } }
```

---

## 5. Physical setup

### 5.1 Markers: placed by reference points, no tape measure
- Four ArUco markers, DICT_4X4_50, IDs 0-3. Each is a **55 mm** black square (6×6 cells incl. border) with a 7.5 mm white quiet zone (a 70 mm square), on a card with a 14 mm label band and a 10 mm pointed tip (card 70 × 94 mm). Sheets: `public/markers/cue-vision-markers-{letter,a4}.pdf`, generated from OpenCV's own dictionary by `scripts/gen-markers.mjs`. The 55 mm size keeps the card narrow enough for typical rail caps.
- **Placement rule: tip on the first diamond (sight) from each corner, on the long rails, with the card pointing towards the corner pocket**, edges parallel to the rail. The marker centre is therefore 59 mm from the diamond centre, along the rail towards the corner: (±(3L/8 + 59), ±(W/2 + 93.6)). The card never covers a diamond, so aligning it is easy. Low-tack painter's tape goes under the label band and the far end, never over the black square.
- **Why diamonds:** they are the only standardised reference points on a table that sit outside the playing surface. Under the WPA equipment spec, long-rail sights divide the distance between the corner-pocket centre points (where the cushion nose lines meet) into eighths, and sight centres sit 3 11/16 in (93.6 mm) behind the cushion nose. So the first diamond from each corner is at (±3L/8, ±(W/2 + 93.6)) on every regulation table. The four markers then span 75% of the length and the full width, which is good geometry for pose estimation, and they are out of the way of most bridges and pocket reaches.
- **IDs**, standing at the **head end** (where you break from) and looking down the table:
  - 0 = left rail, nearest you
  - 1 = left rail, far end
  - 2 = right rail, far end
  - 3 = right rail, nearest you

  The cards say this in words with a small table diagram, so nothing needs measuring.
- **Orientation-free:** cards can be rotated any way. The solver runs PnP on the 4 centres, picks each marker's 90° rotation that minimises reprojection error, then refines on all 16 corners.
- **Mistake detection:**
  - If the pose puts the camera below the table, or the residual stays high under every assignment, Calibrate says which markers look swapped.
  - If a marker's position fits ½ diamond off, Calibrate says "marker 2 looks one diamond too far along the rail".
- **Non-standard tables** (bar boxes with odd diamond spacing, or no diamonds): Settings → Markers offers alternative reference presets, each described by a physical landmark. Examples: "card corner touching the corner-pocket jaw point, card edge along the cushion". Phase 3 refines the marker positions automatically by fitting the detected cushion lines and pocket jaws, which also corrects small placement errors and the unknown rail-top height h_m (default 38 mm).
- **Printable page** (`/markers`, true-scale print CSS): a 100 mm check bar ("if this isn't 10 cm, set your printer to 100% / Actual size"), cut lines, alignment ticks, and the placement diagram.

### 5.2 Camera
- **Overhead** (preferred): phone clamped above the table centre, camera looking down. Geometry check: to see a 9 ft table plus rails (≈2.9 m) at the main 1× lens (≈66° horizontal FOV in 16:9 video), the camera must sit about **2.2 m above the cloth**. That is usually *above* typical lamp heights (0.9-1.1 m). Hanging from the lamp therefore usually requires the **0.5× ultra-wide** lens (≈105°). That lens has significant barrel distortion, so the camera model includes radial distortion (§6.2). The Calibrate screen offers a lens picker (via `enumerateDevices` labels) and shows table coverage live.
- **End-rail high angle** (fallback): tripod or stand at one end, ≥ 1.6 m high. Accuracy degrades at the far end (expected ID ≥ 90%), and ball-on-ball occlusion becomes possible. This is flagged in the health checklist.
- Capture 1920×1080 at 30 fps (Phase 6 asks for 60 fps at 1280×720 where supported). Use `facingMode: environment`. Keep the screen on via the Wake Lock API.

---

## 6. Vision pipeline

All vision runs in the worker. Frames arrive as transferred `ImageBitmap`s and are drawn into an `OffscreenCanvas` → `ImageData` → `cv.Mat`. Mats are pooled and freed explicitly; the worker reports leaked Mats in debug builds.

### 6.1 Frame budget (mid-range phone target)

| Loop | Input | Rate | Budget |
|---|---|---|---|
| Motion FSM | low-res rectified gray, 0.25 px/mm (≈ 650×330 on 9 ft) | 10-15 fps (Phase 6: 30-60) | ≤ 8 ms |
| Snapshot detection | full rectified colour, 0.5 px/mm (≈ 1330×695) | once per rest state | ≤ 250 ms |
| Ball ID patches | per-ball zoom rectification at 1.5 px/mm from the full-res frame | once per rest state, moved balls only | ≤ 60 ms |
| Marker re-check | full frame, ArUco | every 5 s while AT_REST | ≤ 80 ms |

### 6.2 Calibration (camera pose + intrinsics)

1. **Detect markers** with `cv.aruco_ArucoDetector` (corner refinement `CORNER_REFINE_SUBPIX` if exposed, else contour refinement). Use the median of corners over 10 frames.
2. **Initial intrinsics:** fx = fy = (w/2) / tan(HFOV/2), (cx, cy) = image centre, distortion k₁ = k₂ = 0. Default HFOV comes from a per-lens table (1×: 66°, 0.5×: 105°, 2-3×: by label), editable.
3. **Initial pose:** `solvePnP(SOLVEPNP_IPPE)` on the 4 marker centres (coplanar). Then disambiguate each marker's rotation (§5.1) and refine with `SOLVEPNP_ITERATIVE` on 16 corners.
4. **Intrinsic refinement (TS, `src/vision/calib/refine.ts`):** a Levenberg-Marquardt minimisation of corner reprojection error over pose (6) + f (1) + k₁ (1), with a weak prior on f (±15%) and k₁ (≈0). This is our replacement for the missing `calibrateCamera`.
   - f is only observable from an oblique view. For a fronto-parallel overhead view the prior dominates, which is fine. With camera height H ≈ 2 m, marker-plane-to-ball-plane offset Δz = h_m − R ≈ 9.4 mm and table radius r ≤ 1.4 m, a 10% error in f moves points by ≤ 0.1·r·Δz/H ≈ 0.7 mm.
   - k₁ is weakly observable from 16 corner points. **Refinement:** a second cue is the straightness of the four cushion lines in the rectified image (plumb-line method), added as a residual once Phase 3 can extract cushion edges.
5. **Ball plane, and why it matters:** using the cloth plane (z = 0) instead of z = R would misplace balls radially by r·R/H, which is about **18 mm** at a corner pocket for an overhead camera at 2.2 m, and worse for angled views. We therefore rectify onto z = R.
6. **Health checklist** (Calibrate screen): 4/4 markers found; reprojection RMS < 1.5 px; whole playing surface inside the frame; table coverage ≥ 0.45 px/mm (otherwise "move closer / use higher resolution"); camera tilt from vertical (overhead vs angled mode); lighting (cloth V channel spread); camera not moving (marker jitter < 0.5 px).
7. **Persist** a `Calibration { tableSpec, intrinsics, distortion, pose, markerLayout, rms, createdAt, deviceLabel }` in Dexie. It is reused on the next launch if the markers re-verify.

### 6.3 Re-verification and "camera bumped"
Every 5 s at rest, re-detect markers and compute reprojection error under the stored pose.
- Error > 3 px, or any marker moved > 1% of the frame width: re-solve the pose from the fresh markers and rebuild the LUTs. Ball positions are in table coordinates, so the game state survives untouched. A toast says "Camera moved, re-calibrated".
- Markers no longer detectable: flag **camera bumped** (red banner), pause shot detection, and keep the last rest state.

### 6.4 Rectification
For each output pixel (u, v) of the rectified image, compute the table point X = (x₀ + u/s, y₀ + v/s, R) with s = px/mm (default 0.5) and a margin of 60 mm beyond the cushion noses so the pockets are visible. Then project with the full camera model: x_cam = R·X + t → normalised → distorted (k₁, k₂) → pixel. The resulting `CV_32FC2` map is converted to fixed-point maps (`convertMaps`) once per pose. Every frame then costs a single `cv.remap(INTER_LINEAR)`.

There are two LUTs: full (0.5 px/mm, colour) and low-res (0.25 px/mm, gray) for motion. Per-ball zoom patches use small on-the-fly maps (1.5 px/mm, 2.4R square).

**Sphere silhouette bias (documented approximation + correction):** viewed off-axis, a sphere's silhouette projected onto z = R is an ellipse elongated away from the camera. Its centre is offset from the true centre by roughly R²·tan α / (d·cos α) (α = ray angle from vertical, d = camera-to-ball distance). That is ≤ 0.2 mm overhead and ≈ 1.1 mm at α = 60°, d = 2.5 m. We know the camera centre C in table coordinates, so we subtract the predicted offset and predict each ball's footprint ellipse (semi-axes R and R/cos α) per location. A coarse 50 mm grid feeds detection.

### 6.5 Detection
1. **Table mask:** the playing-surface polygon inset by 0.6R, plus pocket mouths (balls rest in jaws).
2. **Cloth background model:** convert to CIE Lab. The initial cloth colour is the mode of the 2D (a*, b*) histogram over the table mask (the cloth dominates even with all 16 balls on). The per-pixel background B(x, y) is a large-kernel median of cloth-classified pixels, which captures the lighting gradient. It is updated by EMA on every rest snapshot, using only pixels classified as cloth.
3. **Foreground score:** F = ‖(a, b) − (a_B, b_B)‖ / σ_ab + max(0, |L − L_B| − τ_shadow) / σ_L. **Shadow rule:** pixels with L/L_B ∈ [0.45, 0.95] and chroma shift < 1.5 σ_ab count as cloth-in-shadow. Threshold, then `morphologyEx` open(3) then close(5).
4. **Components** (`connectedComponentsWithStats`), compared with the predicted single-ball footprint area A₁ at that location:
   - A < 0.4 A₁: noise.
   - Occluder (hand / cue / body): area > 6 A₁, or min-area-rect aspect > 3 with length > 3D, or touches the table boundary with area > 2 A₁. The frame is marked `occluded` and the occluder mask is kept (dilated by D).
   - Otherwise a ball cluster with k = round(A / A₁) balls. Candidates come from `HoughCircles(HOUGH_GRADIENT_ALT)` on the component ROI with radius bounds [0.85, 1.15] × predicted radius, plus distance-transform peaks. Pick the k non-overlapping circles (centre distance ≥ 1.8r) that maximise mask coverage.
5. **Sub-pixel refinement:** an algebraic (Kåsa) circle fit, then a Gauss-Newton geometric fit, on mask boundary points within ±0.3r of the candidate circle, with RANSAC outlier rejection (to handle touching balls). Then subtract the silhouette bias (§6.4).
6. **Validation:** coverage ≥ 0.75, fitted radius within ±15%, circularity ≥ 0.8 for isolated blobs.
7. **Output:** `Detection { x, y, r, coverage, patchFeatures }[]`, the occluder mask, and the `occluded` flag.

### 6.6 Ball identification
**Features** per ball, from the 1.5 px/mm zoom patch inside 0.8r (to avoid rim shading and cloth bleed):
- **Specular removal:** drop the brightest connected blob if its area is < 4% of the disc and it is near-saturated.
- **White balance:** once the cue ball is identified, scale RGB so its mean is neutral. Until then, use gray-world on the ball pixels.
- Pixel classes: **white** (L* > L_w, chroma < c_w), **black** (L* < L_k), **colored** (everything else).
- f_white, f_black, f_colored; f_colored_annulus (0.55-0.95r); a chroma-weighted circular mean of hue h̄ and mean L* of colored pixels.

**Likelihood model:** log P(features | id) = log P(pattern | type(id)) + log P(colour | group(id)).
- type ∈ {cue, solid, stripe, eight}.
- Pattern densities (initially Beta distributions over f_white, fitted on synth data and refit on real captures):
  - cue: f_white high, f_colored ≈ 0.
  - solid: f_white low; the number circle covers 0-19% of the visible disc depending on how the ball came to rest.
  - stripe: f_white anywhere from ~0.15 to ~0.85, with colour present in the annulus even when a white cap faces up.
  - eight: f_black high.
- Colour groups: Gaussians in (a*, b*, L*) for yellow, blue, red, purple, orange, green, maroon. Maroon and red are separated mainly by L*, purple and blue by hue. Prototypes adapt per session from confidently identified balls (EMA, confidence > 0.9).

**Joint assignment:** a Hungarian assignment of detections × available IDs (pocketed balls are excluded; dummy "unknown" columns cost τ_unknown). This is the key ambiguity breaker: with one yellow-solid-like and one yellow-stripe-like ball, the joint optimum labels the whiter one the 9 even when neither alone is confident.
- **Cost:** c(d, id) = −log P(features | id) + λ_d · ‖p_d − p_prev(id)‖ / 10 mm (the distance term applies only to IDs present in the previous rest state).
- **Temporal consistency:** detections within 8 mm of a previous ball keep that ID at near-zero cost (unless a user correction pinned something different). Only moved or new detections are re-identified, against the IDs not already claimed.
- **Confidence:** for each detection, the assignment margin Δc (the cost increase of the best assignment with that pairing forbidden), mapped through 1 − exp(−Δc / κ). Below 0.6 the ball shows a "?" halo on the Live table and appears first in the Correct sheet.
- **Rack/re-rack:** if the ball count increases by ≥ 3 (balls re-racked), run a full re-ID with no temporal prior and raise the "Next rack" card.

### 6.7 Motion / rest state machine
Input: low-res rectified gray. **Energy** E_t = fraction of table-mask pixels with |I_t − I_{t−1}| > τ_n, where τ_n = 4·MAD of the diff image measured at rest (an adaptive noise floor).

```
AT_REST ──E>e_hi for 2 frames, or occluder appears──► MOVING
MOVING  ──E<e_lo and no occluder──► SETTLING(t0)
SETTLING ──E>e_hi or occluder──► MOVING
SETTLING ──quiet for ≥ settleMs (default 1000)──► snapshot → AT_REST
```

- **Snapshot:** full-res detection on the per-pixel median of the last 3 frames, then ID, then emit `TableState`.
- **No-change filter:** if every ball is within 8 mm of its previous position and the ball set is unchanged, no shot happened (practice strokes, someone walking past). The event is dropped and positions are refreshed silently.
- **Shot vs placement:** the MOVING segment records `freeMotionFrames`, the frames with E > e_hi and *no* occluder. A segment with freeMotionFrames ≥ 3 or any ball pocketed is a **shot**. A segment where only the cue ball changed, and only while occluded at its location, is a **placement** (ball in hand or spotting). Placement updates the state without creating a ShotRecord.

### 6.8 Phase 6: motion tracking
- During MOVING, run the high-rate loop on the low-res LUT (target 30 fps, request 60 fps capture). Subtract the pre-shot background (the last rest frame with the balls inpainted from the cloth model) to get moving-blob masks.
- **Identity by origin:** tracks start at known rest positions, so a track takes the ID of the rest ball it leaves from. Constant-velocity Kalman filter + Hungarian association; balls rest-matched again at the end.
- **Motion blur is signal:** at 1/60 s exposure a ball at 1.5 m/s smears ≈ 25 mm. The blob's second-moment major axis gives the travel direction per frame. It is fused with centroid positions.
- **First object ball:** the first non-cue ball whose centre departs > 0.5R from its rest position. Contact time t_c is interpolated from the cue track.
- **Direction:** a line fit anchored at the ball's precisely known rest position, through centroids and streak axes, up to the first deviation (cushion or ball contact, detected by a RANSAC residual jump) or 400 mm, requiring ≥ 150 mm. **Refinement:** the object ball travels in a straight line until its first collision regardless of spin, so using the whole straight segment (not just 150 mm) reduces noise.
- **First contact / fouls:** the first ball the cue ball contacts (cue track deflection + the object ball starting to move within ±1 frame) gives "wrong ball first". "No rail after contact" is a stretch goal; until then it stays a user toggle.
- **Rolling shutter:** phone sensors read rows over ~10-30 ms. Each row's timestamp is modelled as t_frame + row·t_readout (t_readout estimated per device from a straight-line motion fit). This matters only for fast balls and is recorded in TODO if deferred.

---

## 7. Engine

All units are mm, seconds, and radians internally; degrees appear only at the UI and stat boundaries.

### 7.1 Shot geometry
Given cue ball C, object ball O, and the pocket's aim point A:
- Object direction û = (A − O)/|A − O|. Ghost ball G = O − 2R·û.
- Aim direction d̂ = (G − C)/|G − C|. Cut angle φ = angle(d̂, û), reject if φ > φ_max = 80°.
- D_c = |G − C| (cue travel to contact), D_o = |A − O| − (capture depth) (object travel).
- Approach angle ψ = angle(û, −n̂_pocket) (0 = straight into the mouth).
- **Path checks** (swept circle, clearance 2R): segment C→G against every other ball (excluding O); segment O→A against every other ball (excluding C, since C sits at G after contact, which is behind O). The ghost centre must lie inside the ball-centre region of the table (≥ R from every cushion line) unless it is inside a pocket mouth. Any failure gives P = 0, with the blocking ball recorded for the reasoning text.

### 7.2 Make probability
Aim error Δ (cue direction, ~N(0, σ_aim)) shifts the cue ball laterally by e = D_c·Δ at contact. The contact offset b = 2R sin φ gives db = 2R cos φ dφ, so the object ball direction error is

  δθ_ob = D_c·Δ / (2R cos φ)  →  σ_ob = σ_aim · D_c / (2R cos φ).

**Refinement (noise floor):** σ_ob,total = √(σ_ob² + σ_floor²), with σ_floor = 0.25° default (throw variability, cloth roll-off, table roll). Without it, near-touching shots report P = 1.000. It is configurable; set it to 0 for the brief's exact formula.

**Pocket tolerance:** θ_tol = atan(w_eff(ψ) / D_o), and

  **P(make) = erf( θ_tol / (√2 · σ_ob,total) )**.

**Effective half-window** w_eff(ψ): piecewise-linear tables (configurable, mm). Defaults are loosely based on published effective-target-size analyses for slow-to-medium speed, scaled by mouth width:

| ψ | corner (114 mm) | side (127 mm) |
|---|---|---|
| 0° | 28 | 35 |
| 20° | 25 | 26 |
| 35° | 20 | 14 |
| 45° | 15 (rail-hugging) | 7 |
| 55° | 0 (reject) | 0 (reject) |

Tables scale linearly with (mouth − 2R)/(default mouth − 2R) when the user changes pocket widths. The aim point A is the mouth centre shifted 0.3R inward along n̂. Asymmetric windows (cheating the pocket) are a later refinement.

**Properties (unit-tested):** P is maximal for φ = 0 with other geometry fixed; strictly decreasing in φ, D_c and D_o; 0 for blocked paths, ψ beyond cutoff, or φ > 80°; in [0, 1).

### 7.3 Physics-lite (cue ball after contact)
**Ball state:** position p, velocity v, and spin expressed as the *rolling-equivalent velocity* w (w = v means natural roll). Side spin is ignored.
- **Sliding** (v ≠ w): the slip direction ŝ = (v − w)/|v − w| stays constant, so p(t) is a **parabola**: v̇ = −μ_s g ŝ and ẇ = +(5/2) μ_s g ŝ. Rolling is reached at t_r = 2|v − w| / (7 μ_s g), with final velocity v_r = (5v + 2w)/7.
- **Rolling:** straight line, deceleration μ_r g. Defaults: μ_s = 0.2, μ_r = 0.010, g = 9.81 m/s².
- **Strike** with tip offset b (fraction of R, −0.6..+0.6) at speed V: w₀ = (5/2)·b·V, which gives b = 0.4 for natural roll and b < 0 for draw.
- **Cue ball travel to contact:** 1D sliding/rolling over D_c gives the speed v_c and spin w_c at contact.
- **Collision** (equal mass, frictionless, elastic): the object ball leaves along û with speed v_c·cos φ (spin-free, then slides into roll). The cue ball keeps tangential velocity v_c·sin φ·t̂ and *keeps its spin* w_c·d̂.
  - Limits that fall out: w_c = 0 (stun) moves along the tangent line. w_c = v_c (roll) gives tan θ = 5 sin φ cos φ / (5 sin²φ + 2), so the cue ball ends within 30° ± 4° of the aim line for φ ∈ [15°, 45°], with a maximum of 33.7° at φ ≈ 28°. w_c < 0 (draw) on a straight shot comes back along the line of aim.
- **Shot options:** {stun, follow, draw} × {soft, medium, firm}. Speed classes are cue speeds of 1.2 / 2.2 / 3.6 m/s at contact. The tip offset is solved so that w_c hits its target at contact: 0 for stun, v_c for follow, and the most negative achievable for draw with b ≥ −0.6. Draw is therefore weaker on long, soft shots, as in reality. An option is dropped if the object ball would not reach the pocket.
- **Event loop:** analytic segment intersections with the cushion lines (a quadratic for parabolic segments). Cushion response: v_n ← −e_c v_n, v_t ← 0.9 v_t, w ← v (the ball resumes rolling: a documented simplification). The loop stops when the ball rests, enters a pocket capture region (**scratch**), contacts another ball (**kiss**: the leave is marked uncertain and its bestNextP is down-weighted ×0.5), or after 8 cushions.
- **Output:** a `CueTrajectory { points: Polyline, rest: Vec2 | null, scratched, kissedBallId?, cushions }`.

**Robustness sampling (Refinement):** each option is simulated at speed ×{0.85, 1.0, 1.15}. scratchRisk is the fraction of samples that scratch. bestNextP is averaged over the non-scratch leaves. This rewards shots whose position is forgiving.

### 7.4 Recommender
For each legal target ball, each pocket, and each of the 9 options:

  score = P(make) · (1 + γ · bestNextP(leave)) − λ · P(make) · scratchRisk

with γ = 0.6 and λ = 1.0. bestNextP(leave) is the maximum P(make) over the *next* legal balls after this one is pocketed: in 8-ball, the group after any assignment this shot causes; the 8 if this was the last ball; nothing if this shot is the 8 (bestNextP := 1 for the winning shot).
- The top 3 distinct (ball, pocket) pairs are returned, each with its best option. Ties are broken by higher P(make).
- Each `Recommendation` carries: targetBall, pocket, ghost, aimLine, objectLine, cuePath, tip {vertical b, label center/top/bottom}, speed {class, m/s}, pMake, scratchRisk, leaveBestP, score, and reasoning text.
- **Reasoning text** is templated from features. Cut buckets: straight-in (< 5°), slight (< 15°), half-ball (~30°), thin (> 45°). It mentions distance, the rail if the object ball is frozen to a rail, and the leave: "Thin cut, 34° into the top-right corner, leaves straight-in on the 5."
- **Break shot:** show a fixed card ("Break: cue ball on the head string, firm, centre-ball") and no aim line.
- **Ball in hand:** search cue ball positions on a 40 mm grid over the allowed area (whole table, or behind the head string per ruleset), score = max over shots, show the best placement as a ghost cue ball.
- Optional (default off): a safety-aware term −β·(1 − P)·oppBestP, kept for later.
- **Performance:** ≤ 7 balls × 6 pockets × 9 options × 3 samples ≈ 1.1k trajectories plus ~45k P evaluations, comfortably < 30 ms in JS on the main thread. If not, it moves into a separate engine worker.

---

## 8. Players and sessions

### 8.1 Player profile
`{ id (uuid), name, color (from a 12-colour palette that excludes ball colours), avatar (initials), sigmaAimDeg (default 1.0), sigmaSource ('manual' | 'auto'), createdAt, archivedAt?, mergedInto? }`

- **Settings → Players:** create, rename, change colour, edit σ, archive/unarchive, and merge.
- **Merge A into B:** a single Dexie transaction rewrites every `shooterId`, `opponentIds`, `playerIds`, team member, `breakerId` and `winnerId` from A to B. A is kept with `mergedInto = B` for an audit trail and hidden.

### 8.2 Session setup

| Players | Format |
|---|---|
| 1 | Solo Practice |
| 2 | Singles 8-ball |
| 4 | choice: Singles rotation or Doubles (2 teams of 2) |
| 3, 5-8 | Rotation |

- **Rotation rules:**
  - Winner stays: the queue is the ordered roster, the table holds champion + challenger, the loser goes to the back, and the next challenger is the queue head.
  - Round-robin: all unordered pairs, scheduled with the circle method, cycling.
  - The "Next rack" card shows who is up next, with an override picker.
- **Doubles:** teams A = (a₁, a₂), B = (b₁, b₂). Innings alternate teams, and within a team the members alternate, so the inning order is a₁, b₁, a₂, b₂, a₁, … It continues across racks from where it stopped (configurable: restart with the breaker's team's next member).
- **First breaker:** pick a player, or "Random" (a 1.2 s slot-machine animation, seeded by `crypto.getRandomValues`).
- **Break rule for later racks:** winner / loser / alternate (default alternate).
  - For singles and doubles, alternate means the other side from the previous breaker.
  - For rotation, when the table pair changes, the incoming challenger breaks under "alternate" and "loser"; the champion breaks under "winner".
- **Next rack card:** players, breaker (pre-filled), one tap to confirm, tap a name to change it. This is the only per-rack tap.

### 8.3 Current shooter
- Starts with the breaker.
- Continues while the shot "continues" (§9.2).
- On a miss or foul it switches: singles to the opponent, doubles to the other team's next member, rotation to the other player at the table.
- The "Now shooting" badge shows name + colour. The aim line is tinted towards the shooter's colour (20% mix into cyan).
- **Shooter correction pins that shot's shooter.** Later unpinned shots are re-derived by replaying the turn rules from the pin.

---

## 9. Game logic

### 9.1 Event sourcing
A rack is `RackSetup` plus an ordered list of `ShotObservation { before: TableState, after: TableState, freeMotion, firstContact?, corrections }`.

`replayRack(setup, observations, rules) → { shots: DerivedShot[], state: RackState }` is a pure function in `src/game`. Every correction re-runs it. Persisted ShotRecords store observations plus the last derived fields, so stats queries do not need a replay. Derived fields are rewritten whenever a rack is replayed.

### 9.2 Shot inference (from before/after snapshots)
- pocketed = IDs present before and absent after, excluding balls the user marked "still on table".
- scratch = cue ball (0) absent after. Cue ball off the table is treated the same way.
- **Legal balls at shot start:**
  - Solo: all object balls.
  - Open table: 1-7 and 9-15.
  - Assigned group: that group.
  - Group cleared: the 8.
- made = (pocketed ∩ legalAtStart ≠ ∅) ∧ ¬scratch ∧ ¬userFoul.
- **Continues:**
  - Break: any object ball pocketed and no foul (8 on the break per ruleset).
  - Otherwise: made and no foul.
  - Solo: always continues.

### 9.3 8-ball rules (WPA World Standard, adapted for no called shots; variants in `RulesConfig`)
- **Break:** the first shot of a rack.
  - Scratch on the break gives the opponent ball in hand behind the head string (WPA). After any other foul, ball in hand is anywhere.
  - 8 on the break (WPA): the breaker re-racks and breaks again (default) or spots the 8 and continues (`respot`). With a scratch, the opponent chooses: re-rack, or spot the 8 and take ball in hand behind the head string. The app defaults to re-rack, and the Next rack card offers the alternative.
  - The table is open after the break regardless of balls made (WPA). Option `breakAssigns`.
- **Open table:** the first shot pocketing only one group's balls assigns that group to the shooter. If both groups are pocketed on one open-table shot, the table stays open (default; option `majority`).
- **8-ball:** legal only if the shooter's group was cleared *before* the shot. Pocketing it then without a foul wins.
  - Pocketing the 8 early (including on the same shot as the last group ball) loses.
  - The 8 with a scratch or foul loses.
  - The 8 jumped off the table loses (indistinguishable from pocketed, so treated as pocketed).
- **Fouls visible from snapshots:** scratch. Not visible (wrong ball first, no rail, push): a user toggle in the Correct sheet until Phase 6 detects first contact.
- **Ball in hand:** the next placement (§6.7) is accepted without a ShotRecord. The Live screen shows the recommended placement, and the user can also drag the cue ball on screen (both work; the camera re-read wins if they disagree).
- **Forfeit/concede:** a game-menu action, not a per-shot tap.
- **Game end** produces a GameRecord and the Next rack card.

### 9.4 Correct-this sheet (one tap opens it; shows the last shot by default, and any shot from Review)
- Change a ball's ID (pick from the remaining IDs; the swap partner is suggested).
- Mark a ball as pocketed / not pocketed. Add a missed ball. Remove a phantom ball.
- Change the shooter.
- Toggle foul (wrong ball first / no rail / other).
- Mark "not a shot" (e.g. the table was bumped).

All of these are stored as `Correction` records on the observation, followed by a replay.

---

## 10. Data model (Dexie, `src/data/db.ts`, schema v1)

```
players:      id, name, archivedAt, createdAt
sessions:     id, createdAt, endedAt, format.kind, *playerIds
games:        id, sessionId, [sessionId+index], *playerIds, winnerId, startedAt
shots:        id, gameId, sessionId, [gameId+index], shooterId, *opponentIds, createdAt
calibrations: id, createdAt
settings:     key
```

- **GameRecord:** sessionId, index, playerIds, teams?, breakerId, winnerId | winnerTeam, endReason (`eightMade` | `scratchOnEight` | `earlyEight` | `forfeit` | `soloCleared` | `abandoned`), startedAt, endedAt, rulesSnapshot.
- **ShotRecord:** gameId, sessionId, index, before, after, shooterId, teamId?, opponentIds, shotType (`break` | `shot`), pocketed, scratch, fouls, made, turnContinued, recommendations (top 3, compact), sigmaAtShotDeg, visionConfidence (min ID confidence), corrections.
  - Phase 6 adds firstObjectBallId, initialDirectionRad, inferredPocketId, aimErrorDeg, firstContactBallId.
- Schema migrations use Dexie `version(n).upgrade()` only. Never destructive.
- `navigator.storage.persist()` is requested on first session start. Safari may evict unpersisted, non-installed site data after 7 days without use, so the app prompts users to install to the home screen.
- **Backup:** Settings → Export all data (JSON file download) / Import (merge by id). This is the only way data leaves the device, and only by explicit user action.

---

## 11. Stats (`src/engine/stats`, pure, fixture-tested)

**Definitions:**
- **Turn (inning)**: a maximal run of consecutive shots by the same shooter within a rack.
- **Opponent** of a shot: the next shooter in turn order (singles: the other player; doubles: the next member of the other team; rotation: the other player at the table).
- Every stat filters on shooterId, with dashboard filters for player, session, date range, opponent, and format.
- **Doubles:** shot stats count only the player's own shots, and win rate is reported per team as well as per player.
- **Sample-size rule:** a card greys out when n < 20 qualifying events (n < 10 for per-rack/per-game stats: run-out, break spread, win rate). Info sheets also show a 95% Wilson interval for proportions.

1. **Pot % [S]:** qualifying = the shooter's non-break shots. Success = made, as defined in §9.2: open table means any object ball except the 8; solo means any ball. Secondary numbers: total balls pocketed and balls per shot. The info sheet notes that safeties count as misses because intent is unknown.
2. **Shape quality [S]:** for each shot where the shooter continued (break included), the engine's best P(make) from the actual after-state over the shooter's next legal balls, using σ_at_shot. Shown as the session mean and a trend. The heatmap plots the cue-ball rest positions binned on the table SVG (100 mm hex bins, colour = mean shape quality, opacity = count).
3. **Aim error [M]:** inferred pocket = the pocket whose acceptance cone (aim point ± w_eff, seen from the object ball) contains the initial direction, else the one with the smallest angular distance to the window edge. Signed error = direction − angle(O → aim point of that pocket), positive = overcut (rotated away from the cue-ball side) and negative = undercut. Reports the mean (bias) and SD (precision), excluding |error| > 6° (likely a safety or wrong pocket inference; the exclusion count is shown). Until Phase 6: "needs motion tracking".
4. **Run-out conversion [S]:**
   - Opportunity = a turn that starts with the shooter's group fully on the table (all 7) or with an open table, and *no clusters*.
   - Cluster = any pair of balls with centre distance < 1.5D (gap < 0.5D) where at least one ball is the shooter's legal ball or the 8 (open table: any non-cue pair).
   - Break turns count if they start an opportunity, since the post-break state is the turn's real start: the opportunity is evaluated on the state *after* the break shot when the breaker continues.
   - Conversion = opportunities in which the shooter wins the rack within that turn.
5. **Sell-out rate [S]:** qualifying = turns ending in a miss (last shot: no legal ball pocketed, no foul, no scratch). Sold out = the opponent's best P(make) on the resulting table ≥ 0.70, using the opponent's σ at that time. Not applicable in Solo.
6. **Break spread [S]:** after each break shot, the mean nearest-neighbour distance (mm) over all balls still on the table, cue ball included. Secondary: balls made on the break. Per-rack stat (n threshold 10).
7. **Win rate [S]:** per player, overall; per opponent; when breaking vs not; by format (singles / doubles team / rotation). Solo racks are excluded.

**Head-to-head:** pick two players; their seven stats side by side, computed over *all* their games or only games against each other (toggle), plus a W-L record, current streak, and the last 10 results.

**σ auto-update (Phase 6):**
- Convert each measured object-direction error into a cue aim error: Δ = δθ_ob·2R·cos φ / D_c.
- Remove the per-player bias (mean).
- Estimate the variance with a conjugate inverse-gamma prior centred on the current σ (prior weight equivalent to 15 shots), over a rolling window of 100 shots, excluding |Δ| > 4σ.
- The user can lock σ to manual.

---

## 12. UI / design

### 12.1 Visual language: "TV broadcast overlay"
- **Tokens** (`src/ui/theme/tokens.css`):
  - bg `#07090C`, panel `#0D1116` at 88% opacity with a 1 px `#1B232C` hairline, text `#E8EEF3`, dim `#8796A5`.
  - Accent cyan `#22E6FF` (aim line, ghost outline, pocket glow), magenta `#FF4FD8` at 70% for dashed cue paths, success `#3DDC97`, warning `#FFC857`, danger `#FF5A5F`.
- **Type:** Barlow Condensed (600/700) for numerals with `font-variant-numeric: tabular-nums`; Barlow for labels. Both are self-hosted.
- **Table SVG:**
  - `viewBox` in table mm.
  - Cloth: a felt colour (configurable; auto-suggested from the camera cloth sample) with an `feTurbulence` noise texture at 4% and a vignette.
  - Rails: a wood gradient; diamonds (mother-of-pearl ellipses) at L/8 and W/4 spacing.
  - Pockets: dark radial gradients. The target pocket gets a cyan glow (`feGaussianBlur`), pulsing at 1.6 s.
- **Balls:**
  - Base colour disc, a radial gloss highlight, and a rim shadow.
  - Stripes: a white disc with a coloured band clipped to the circle.
  - A number disc with the digit. A soft contact shadow.
  - A low-confidence ball gets a dashed amber halo + "?".
- **Overlays:**
  - Aim line: cue → ghost, cyan, 2.5 px with glow, tinted towards the shooter's colour.
  - Ghost ball: cyan outline.
  - Object line: ghost → pocket, thin cyan.
  - Predicted cue path: magenta dashes, with the rest position as a hollow circle.
- **Motion:** after each rest state, balls glide to their new positions with a critically damped spring (~350 ms). Pocketed balls shrink and fade into their pocket, moving into a "pocketed" tray strip. Honours `prefers-reduced-motion`.

### 12.2 Live screen (landscape)

```
┌──────────────────────────────────────────┬─────────────┐
│ [● Now shooting: Alex]        status pill│ P(make) 82% │
│                                          │ [tip icon]  │
│            TOP-DOWN TABLE (SVG)          │ medium·draw │
│      aim line • ghost ball • cue path    ├─────────────┤
│                                          │ Pot 71%     │
│                                          │ Shape 0.64  │
├──────────────────────────────────────────┤ Win 3–1     │
│ [Best] [Alt 1] [Alt 2]  [Correct]  [cam] │ streak ●●●○ │
└──────────────────────────────────────────┴─────────────┘
```

- **Status pill:** AT_REST / MOVING / SETTLING / OCCLUDED / CAMERA BUMPED.
- **[cam]:** toggles a picture-in-picture camera preview with the detection overlay.
- **Side panel:** the current shooter's Pot % and shape quality (last shot + session average), plus session standings for every player (W-L, racks).
- **Reasoning text** sits under P(make).
- **Portrait:** a "rotate your phone" overlay (iOS cannot lock orientation). Android installed PWA: `screen.orientation.lock('landscape')` where allowed.

### 12.3 Screens
- **Home:** resume session, new session, sim mode, stats, players, settings; calibration status chip.
- **New Session:** player count stepper (1-8) → format choice (if 4) → player pickers (existing or new inline) → rotation rule → first breaker (pick / random animation) → break rule → Calibrate (if needed) → Live.
- **Calibrate:** live camera with marker overlays (ID, corners, reprojection), table outline reprojected, lens picker, health checklist, "Print markers" link, placement guide (diagram that highlights any marker not found or looking misplaced).
- **Live:** §12.2.
- **Sim Mode:**
  - Same Live UI, but the table is fed by drag-and-drop instead of the camera, and the session setup is identical.
  - "Commit rest state" stands in for a camera snapshot, so you can drag balls (to pocket one, drop it on a pocket) and then commit.
  - "Play shot" executes the selected recommendation stochastically: the object ball is pocketed with probability P(make), and the cue ball rests at a sampled leave.
  - Every shot goes through the same game reducer as camera play.
- **Review:** per rack, a timeline scrubber; each step replays before→after with the animation, its metrics (made, shape quality, recommendation vs outcome, σ) and a Correct button.
- **Stats:** filter bar, the seven cards (big number, sparkline, one-line explanation, info sheet with formula, n=), the shape heatmap, the head-to-head view.
- **Players:** profile list, detail page with a σ history chart.
- **Settings:** table size/custom dimensions, pocket widths, marker reference preset (first diamond / alternatives), camera lens + HFOV override, px/mm, settle time, rules config, σ per player, data export/import, about/privacy.
- **Markers:** printable page.

---

## 13. PWA, hosting, privacy
- **Manifest:** name "Cue Vision", `display: standalone`, `orientation: landscape`, theme `#07090C`, icons 192/512 + maskable + apple-touch-icon (generated from one SVG by `@vite-pwa/assets-generator`).
- **Service worker:** precaches the app shell, fonts and `vendor/opencv/opencv-5.0.0-r1.js` (raise `maximumFileSizeToCacheInBytes` to 20 MB). `registerType: 'prompt'` shows an "Update available" toast. It is never activated mid-session.
- **`vercel.json`:**
  - `Cache-Control: public, max-age=31536000, immutable` for `/assets/*` and `/vendor/opencv/*` (the filename is versioned).
  - `no-cache` for `/sw.js`, `/manifest.webmanifest`, `/index.html`.
  - `Content-Type: application/wasm` for `*.wasm`.
  - SPA rewrite of non-file routes to `/index.html`.
  - **No COOP/COEP** (§0).
- **Privacy:** camera frames never leave the device. No analytics, no telemetry, no network calls after load except the service-worker update check. README states this.

---

## 14. Testing and acceptance

| Area | Method | Target |
|---|---|---|
| Engine | Vitest unit + property tests (seeded random geometries) | 100% line/branch/function coverage on `src/engine/**`, enforced in the Vitest config |
| Make model | Straight-in is the max; monotone in φ, D_c, D_o; blocked = 0; φ > 80° = 0 | — |
| Physics-lite | Analytic limits: stun follows the tangent; roll matches tan θ = 5 sin φ cos φ / (5 sin²φ + 2) and stays within 30° ± 4° for φ ∈ [15°, 45°]; draw on a straight shot reverses; energy decreases; cushion reflection angle | — |
| Recommender | Never suggests illegal balls (property test across random racks and group states); the 8 only when the group is cleared | — |
| Game | Fixture racks replayed through `replayRack`: singles, doubles alternation, rotation (winner-stays and round-robin), each break rule, 8-ball loss cases, ball in hand, corrections (shooter reassignment moves stats) | — |
| Stats | Fixture sessions with hand-computed expected values for all seven stats + filters + head-to-head | — |
| Vision (synth) | `tools/synth` ray-traced frames, run through the real worker pipeline in Node | Position error median < 5 mm; ID accuracy ≥ 97% overhead, ≥ 90% angled; metrics printed as a table and written to `tools/synth/output/metrics.json` |
| Phase 6 (synth) | Motion sequences with motion blur + rolling shutter | Aim-direction error median < 1° |
| UI | Component tests for critical flows (session setup, Next rack card, Correct sheet) with Testing Library; Playwright smoke test of Sim Mode in CI | — |

### Synthetic frame generator (`tools/synth`)
- Pure TS **ray tracer** (not a planar warp). A planar warp would draw balls as flat discs and hide exactly the parallax error the pipeline has to handle.
- **Scene:**
  - Cloth plane with a texture and a lighting gradient.
  - Rails with markers on the rail tops at h_m.
  - 16 spheres with UV-mapped textures (base colour; stripe band; number disc with digit). Each ball gets a random 3D orientation.
  - Phong shading with 1-3 area lights (soft shadows, speculars).
  - Optional occluders: a cue cylinder and a hand ellipsoid.
- **Camera:** random pose (overhead jitter ±5°, or angled 35-65° from vertical), FOV, k₁ distortion.
- **Post:** Gaussian noise, blur, gamma, JPEG-like quantisation, white-balance shift.
- **Determinism:** seeded with a 32-bit RNG (mulberry32).
- **Output:** PNG (`pngjs`) + `truth.json` (ball ids/positions, camera intrinsics/pose, marker corners, occluded IDs). Tests render in memory. The CLI writes to `tools/synth/output/` (gitignored).
- **Motion sequences** (Phase 6): trajectories from the engine physics-lite, rendered at 60 fps with 8 sub-frame samples per exposure.

---

## 15. Risks and open questions
1. **Stripe/solid ambiguity** when a stripe rests with a white cap up, or a solid rests number-up. Mitigations: the annulus colour feature, joint assignment, temporal identity, and the confidence halo + Correct sheet. Measured continuously with synth data.
2. **Cloth close to ball colours** (blue cloth vs the 2/10, green cloth vs the 6/14). The Lab chroma model may fail there, so edge-based Hough is the fallback. Synth sweeps over cloth colours.
3. **Overhead mounting height vs lamp height** forces the ultra-wide lens and distortion. Mitigated by the k₁/k₂ camera model and the plumb-line refinement.
4. **iOS Safari camera quirks:** no orientation lock, `getUserMedia` resolution negotiation, thermal throttling over long sessions. Mitigations: an adaptive analysis rate and a thermal "eco mode" toggle.
5. **OpenCV 5.0.0 is a new major version.** If a blocking bug appears, fall back to `@techstark/opencv-js@4.12.0-release.1` (ArUco to be re-verified) or js-aruco2 for markers.
6. **Practice-stroke / bystander false shots:** covered by the no-change filter and the free-motion rule. Residual errors are fixed with "not a shot".
7. **Rules (confirmed):** WPA World Standard 8-ball, adapted for no called shots (any legally pocketed ball counts, any pocket for the 8). The variant switches in `RulesConfig` stay, but the defaults are WPA.
