# TODO / deferred work

Every stub or deferral in shipped code is listed here with an id. Code markers use
`TODO(stub:T-###)`, and `npm run check:stubs` (run in CI) fails on untracked markers.

| Id    | Item                                                                                                                     | Resolved in                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| T-002 | Optional checkerboard/ChArUco intrinsic calibration (the OpenCV build has no `calibrateCamera`; needs a TS Zhang solver) | Post-Phase 6                                                    |
| T-003 | Automatic marker-position + rail-height refinement from detected cushion lines and pocket jaws                           | Phase 3                                                         |
| T-004 | Aim error stat card shows "needs motion tracking"                                                                        | Phase 6                                                         |
| T-005 | Fouls not visible from snapshots (wrong ball first, no rail) are user-toggled                                            | Phase 6 (wrong ball first); no-rail detection is a stretch goal |

**Deferred without a stub (not a code stub, nothing to mark):**

- Angled-camera detection accuracy (synth: recall ≈ 0.61, ID ≈ 0.84 vs targets 0.95 / 0.90).
  The shaded underside of a ball is partly read as cloth-in-shadow, so blobs are lopsided along
  the camera axis. Next: fit the expected silhouette ellipse to the outer cloth boundary.
  Overhead mounting is recommended until then.
- Overhead ID accuracy on the small test set is 0.93 (0.985 on the 30-scene dev set) vs the 0.97
  target; hard pairs are green-on-green cloth and maroon-on-red cloth.
- Rack clusters (touching balls) have no synth rack-scene test yet.
- Snapshot detection is ~100-175 ms in Node (first ~300 ms); on a phone this may exceed the
  250 ms budget. Profile the per-pixel foreground pass and blob analysis.
- Motion thresholds (eHi/eLo, rail band, static-occluder re-baseline) are tuned on synth only.

- Rolling-shutter model in tracking and the synth motion renderer (SPEC §6.8). For straight,
  constant-velocity motion a row-time offset moves samples along the ball's line, not off it,
  so the anchored direction fit is unaffected; it only skews speeds and contact timing slightly.
  Revisit if real captures show direction bias for fast balls.
