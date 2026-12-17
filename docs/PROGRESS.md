# Progress

Production: _pending first merge_

| Phase                                             | Branch             | PR        | Preview                 | Status    |
| ------------------------------------------------- | ------------------ | --------- | ----------------------- | --------- |
| 0: Scaffold, infra, design system, table renderer | `phase-0-scaffold` | [#1](https://github.com/0x0A8/cue_vision/pull/1) | [preview](https://cuevision-git-phase-0-scaffold-0x0a8s-projects.vercel.app) | Merged |
| 1: Shot engine + Sim Mode | `phase-1-engine-sim` | [#2](https://github.com/0x0A8/cue_vision/pull/2) | [preview](https://cuevision-git-phase-1-engine-sim-0x0a8s-projects.vercel.app) | Merged |
| 4: Game flow, sessions, turns | `phase-4-game-flow` | [#3](https://github.com/0x0A8/cue_vision/pull/3) | [preview](https://cuevision-git-phase-4-game-flow-0x0a8s-projects.vercel.app) | Merged |
| 5: Stats dashboard + review | `phase-5-stats-review` | [#4](https://github.com/0x0A8/cue_vision/pull/4) | [preview](https://cuevision-git-phase-5-stats-review-0x0a8s-projects.vercel.app) | Merged |
| 2: Synth frames + calibration | `phase-2-synth-calibration` | [#5](https://github.com/0x0A8/cue_vision/pull/5) | [preview](https://cuevision-git-phase-2-synth-calibration-0x0a8s-projects.vercel.app) | Merged |
| 3 + 6: Detection, ID, live sessions, motion tracking | `phase-3-detection-id` | [#6](https://github.com/0x0A8/cue_vision/pull/6) | [preview](https://cuevision-git-phase-3-detection-id-0x0a8s-projects.vercel.app) | In review |

## Notes

- Production: https://cuevision-0x0a8s-projects.vercel.app (phases 0, 1, 2, 4, 5 merged).

- Vercel Git integration connected (project `cue_vision`). Previews are public; checked in headless Chromium: OpenCV 5.0.0 loads in the worker, ArUco self-test passes.
