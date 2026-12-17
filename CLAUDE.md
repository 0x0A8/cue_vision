# Cue Vision: notes for Claude

Phone PWA that tracks a pool table through the camera. Full spec: `docs/SPEC.md`. Plan and phases:
`docs/PLAN.md`. Progress and URLs: `docs/PROGRESS.md`. Deferred work: `docs/TODO.md`.

## Commands

- `npm run dev`: Vite dev server (localhost). `npm run dev:https`: LAN HTTPS for phone testing.
- `npm run typecheck`: `tsc -b` over the engine (no DOM), worker, app, test and node projects.
- `npm run lint`: ESLint, including architecture boundaries. Zero warnings allowed.
- `npm test`: unit tests. `npm run test:coverage` enforces 100% coverage on `src/engine`.
- `npm run test:vision`: OpenCV-in-Node and synthetic-frame vision tests.
- `npm run check:stubs`: every `TODO(stub:T-###)` must be listed in `docs/TODO.md`.
- `npm run build`: production build into `dist/` (Vercel runs the same).
- `npm install` runs `scripts/vendor-opencv.mjs`, which copies OpenCV.js to `public/vendor/opencv/` (gitignored).

## Architecture boundaries (enforced by eslint-plugin-boundaries + tsconfig projects)

- `src/engine/`: pure TS, no DOM, imports nothing outside itself. Geometry, make probability,
  physics-lite, recommender, stats math. 100% unit tested.
- `src/game/`: rules, turns, sessions. Imports `engine` only. No DOM.
- `src/vision/`: vision worker (classic worker, OpenCV via `importScripts`). Imports `engine` only.
  The UI talks to it only through `protocol.ts` and `client.ts`.
- `src/data/`: Dexie repositories. Imports `engine` and `game`.
- `src/ui/`: React screens and components. May import everything above.
- `tools/synth/`: synthetic frame generator (Node). Imports `engine` and `vision`.

## Conventions

- Units: millimetres, seconds, radians inside the engine. Degrees only at the UI and stat boundaries.
- Table frame: origin at the centre of the playing surface, +x towards the foot (head end at -x),
  +y to the left when standing at the head end, z up. SVG uses the same mm with y flipped (`toSvg`).
- No placeholder or mock implementations in shipped code. A stub needs `TODO(stub:T-###)` plus a
  `docs/TODO.md` row.
- OpenCV Mats are always `delete()`d (try/finally). Use our structural types in
  `src/vision/cv/types.ts`, not the package typings (they omit aruco).
- Game state is event-sourced: derive the rack state by replaying shot observations plus
  corrections; never mutate derived fields in place.
- Camera frames never leave the device. No analytics, no network calls besides loading the app.
- Seed every random generator in tests and the synth generator.
- Do not put model identifiers in commits, PRs or code.

## Branch / PR workflow

1. Branch `phase-N-<short-name>` from `main`. Small, clear commits.
2. Before pushing: typecheck, lint, check:stubs, test:coverage, test:vision, build.
3. Open the PR via the REST API (`gh api repos/0x0A8/cue_vision/pulls ...`); gh porcelain is
   unavailable in cloud sessions. The body covers: changes, test results (incl. synth metrics),
   and a "How to verify on phone" checklist.
4. The Vercel Git integration builds the preview. Read the URL from the PR's deployment
   statuses, then add it to the PR body and `docs/PROGRESS.md`.
5. Stop and hand the preview URL to the user. Merge only when told "merge": squash, delete the
   branch, confirm the production deploy.
