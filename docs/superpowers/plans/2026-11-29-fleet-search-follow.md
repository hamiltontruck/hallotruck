# Fleet Search and Follow Implementation Plan

**Goal:** Find a vehicle by plate/tracking number and reliably recover or follow its GPS on the Admin map.
**Architecture:** Local authorized fleet search; explicit React selection/follow state; stable MapLibre markers and gesture-aware camera effects.
**Tech Stack:** React, TypeScript, MapLibre, existing Node/esbuild regression runner.
**Spec:** docs/superpowers/specs/2026-11-29-fleet-search-follow-design.md

## Constraints
Admin map only; existing data reads; preserve zoom during follow; manual gestures pause follow; never invent GPS or mark hardware as driver availability.

## Review focus
Missing GPS, changed fleet during follow, older fixes while selected, equivalent plate formatting, 320px controls.

## Tasks
- [x] Add failing domain tests for normalized plate/trip matching, empty query, missing identifiers and camera selection policy.
- [x] Implement a small fleet map navigation module and integrate search above map, selected vehicle summary and Follow/Recenter/Show all controls.
- [x] Age freshness on a clock; keep marker identity and preserve manual camera except explicit navigation/follow.
- [x] Extend regression tests for follow at preserved zoom, paused browsing, selection loss and changed fleet; run lint, build and full regression.
- [x] Browser verification completed with Chromium; real device QA remains separate.
- [ ] Update existing Draft PR #553 and inspect CI.

Validation: local lint/build/full regression and two Chromium browser suites passed. Browser fixtures exercise real React UI with mocked map/GPS APIs; real tracker/tiles still require authenticated preview QA.
