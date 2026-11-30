# Project Handoff & State (PROGRESS.md)

## 1. Current Baseline
- **Last Completed**: `9d74360` — Unified harness under `.harness/scripts/`, added `cartographer-core.mjs`, Git hooks (`post-commit`/`post-merge`), `--self` dogfooding sync (`npm run harness:sync`), and automated smoke tests (`test-harness.mjs`).
- **Health Status**: **ALL PASS** (17/17 passing (0 failing) & `npm run verify` — all 6 gates green).

## 2. Active Target (Single-Batch Scope)
- **Objective**: **v2.2.4 Released** — Automated release pipeline verified all gates, docs, and cross-repo `npx` installation.
- **Acceptance Criteria**: All regression tests green; `v2.2.4` tagged and pushed.

## 3. Architectural Invariants & Learned Gotchas
- **Single Source of Truth (`templates/`)**: All harness scripts, hooks, and skills live under `templates/.harness/` and `templates/.clinerules/`. Always edit `templates/` first, then run `npm run harness:sync` to mirror into kit root.
- **ESM Compatibility in Hooks**: Because `package.json` uses `"type": "module"`, Git hooks under `.harness/hooks/` must use POSIX shell (`#!/bin/sh`) invoking `node .harness/scripts/sync-map.mjs` rather than CJS `require()`.
- **Zero Mock Leakage**: `src/` must never contain `VITE_E2E`, `__isMock`, or `e2e/` imports; all mocks live in `e2e/fixtures/`.
- **E2E Port Isolation**: Playwright `webServer` runs strictly on isolated port `3001` (`reuseExistingServer: false`).

## 4. Upcoming Backlog (Ordered Queue)
- *(All v2.2.0 baseline milestones completed — ready for next feature sprint or npm publish)*
