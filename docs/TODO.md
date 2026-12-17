# TODO / deferred work

Every stub or deferral in shipped code is listed here with an id. Code markers use
`TODO(stub:T-###)`, and `npm run check:stubs` (run in CI) fails on untracked markers.

| Id    | Item                                                                                                                     | Resolved in                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| T-001 | Home shows a static renderer preview and a "Next up" roadmap strip instead of navigation to real screens                 | Phase 1 (Sim Mode), then Phase 4 (sessions)                     |
| T-002 | Optional checkerboard/ChArUco intrinsic calibration (the OpenCV build has no `calibrateCamera`; needs a TS Zhang solver) | Post-Phase 6                                                    |
| T-003 | Automatic marker-position + rail-height refinement from detected cushion lines and pocket jaws                           | Phase 3                                                         |
| T-004 | Aim error stat card shows "needs motion tracking"                                                                        | Phase 6                                                         |
| T-005 | Fouls not visible from snapshots (wrong ball first, no rail) are user-toggled                                            | Phase 6 (wrong ball first); no-rail detection is a stretch goal |
