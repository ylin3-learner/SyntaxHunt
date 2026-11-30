<!-- AUTO-GENERATED VIRTUAL MEMORY POINTER — DO NOT EDIT DIRECTLY -->
<!-- Physical Source of Truth: .clinerules/, .harness/state/PROGRESS.md, .cartographer/PROJECT_MAP.md -->
# Agentic Governance Control Plane (Virtual Memory Projection)

This repository is governed by **agentic-governance-harness** (Zero-Dependency Meta-Harness).
Use **Progressive Disclosure**: inspect the L0 index below and load full pages only on demand:

## 0. Human-Harness Interaction Contract (Mandatory Affordance Rule)
- **The Contract**: The human never memorizes CLI flags; in return, **YOU MUST end every response with a 3-line Human Next-Step Prompt Card** so the human always knows what to say next:
  > 🧭 **[Harness 狀態]**：<一句話說明目前進度與綠燈狀態>
  > 💬 **[你可以直接對我說]**: ①「<最推薦的下一步自然語言短語>」 ｜ ②「<替代選項，例如：體檢並提交推送>」

## 0. Quick Harness Fix Guide
- If `npm run verify` shows CRLF line-ending errors, file sync mismatches, or regex escape syntax errors, run `npm run harness:fix` to automatically repair.
- The `harness:fix` script is registered in `package.json` and can be invoked anytime to normalize line endings and fix common harness hygiene issues.

## 0. Zero-Memorization Autonomous Reflexes (Human Speaks Natural Language Only)
- **On Session Start / "開工" / `go`**: Silently run `npm run go` first to sync map, prune stale backups/cold rules, and load ground-truth state.
- **On Multi-File Task Request**: Silently run `npm run plan:sprints -- <files>` and `npm run validate-plan` before editing code (never ask human to run planning scripts).
- **On Verification / "體檢" / `check`**: Silently run `npm run check` (SHA-256 verify + timeout audit + 4-arm ablation).
- **On "commit and push" / "提交推送" / `ship`**: Automatically execute `npm run commit:context` -> apply `humanDocBrief` doc updates if emitted -> run `npm run commit -- --auto` -> run `git push`.
- **On Enterprise Stealth / "公司隱形版" / `cloak`**: Run `npm run cloak` to auto-select Track A/B and emit the global MCP snippet.

## 1. Progressive Rule Directory (L0 Index — Load On Demand)
- `.clinerules/01-system-constraints.md` (~3514 tok | vitality: 33.0691) — System Constraints & Architectural Boundaries: All code changes MUST pass `npm run verify`
- `.clinerules/02-architecture-patterns.md` (~369 tok | vitality: 33.0691) — Architecture & Resilience Patterns (Web & Serverless): **Client-First Compute**: Execute deterministic scoring
- `.clinerules/skills/eval/SKILL.md` (~271 tok | vitality: 33.0691) — Skill: /eval (Sandboxed Benchmark & Trace Anomaly Diagnostics): `TOOL_THRASHING`: Repeated identical failures
- `.clinerules/skills/handoff/SKILL.md` (~218 tok | vitality: 33.0691) — Skill: /handoff (Commit-First Ground-Truth Checkpoint)
- `.clinerules/skills/onboard/SKILL.md` (~559 tok | vitality: 33.0691) — Onboarding Workflow (Zero-Crawl, Token-Optimized): **If MCP is available**: Call the `sync_codebase` tool dire
- `.clinerules/skills/plan/SKILL.md` (~281 tok | vitality: 33.0691) — Skill: /plan (Deterministic Implementation Planning Gate): `## Goal` & `## Key Changes` (explicit file paths a
- `.clinerules/skills/sprint/SKILL.md` (~1680 tok | vitality: 33.0691) — sprint: **Resume next planned batch**: Invoke `/sprint` without arguments to automatically read `.harness/stat
- `.clinerules/03-methodology.md` (~2848 tok | vitality: 24.932) — Methods & Methodology (03-methodology.md): 原狀：文字規則 "Don't use cat << EOF"

## 2. Physical Memory Page Table
- **Codebase Topology & Aggregate Roots**: Read `.cartographer/PROJECT_MAP.md` (or run `node .harness/scripts/inject-context.mjs <files>`)
- **Active Baseline & Learned Gotchas**: Read `.harness/state/PROGRESS.md`
- **Workflow Playbooks (Skills)**: Load `.clinerules/skills/{onboard,plan,sprint,eval,handoff}/SKILL.md` on demand

## 3. Detected Project Stack
- Runtime: Zero-Dependency Node.js ESM + Deterministic Governance Harness

## 4. Mandatory Execution & Commit Gates
1. **Plan Before Multi-File Edits**: Write `.cartographer/implementation_plan.md` and validate via `npm run validate-plan`.
2. **Verify Before Commit**: Run `npm run verify` (enforces 10 static hygiene gates & `>=80%` core coverage).
3. **Structured Commit & Auto-Gotcha**: Commit via `npm run commit -- --type=<type> --scope=<scope> --summary="..." --why="..." --how="..." --what="..." --verify="..."` (if `--type=fix`, MUST include `--gotcha-rule="..."` to auto-persist into `.harness/state/PROGRESS.md`).
4. **Safe Finish Order**: Run `npm run harness:sync` BEFORE `npm run commit -- --auto`, then run `git push` directly (never run `harness:sync` after committing).
5. **Zero-Intervention Human Docs**: Whenever `commit:context` emits `humanDocBrief`, automatically refresh human-facing docs (`README.md` / `README.zh-TW.md`) following `hciRules` before running `npm run commit -- --auto`.
6. **Protected State & Clean Shell**: Never manually edit `.harness/state/PROGRESS.md`, never prefix CLI calls with `timeout <sec>`, and run `npm run commit:context` directly without wrappers.
## 🪙 External Memory Persistence Gotcha

**Rule**: External memory state (`.plan-token`, `ACTIVE_PLAN.json`, `PROGRESS.md`) must be **automatically cleared** after a successful `npm run push` cycle.

- **Purpose**: Prevent stale external memory from outliving the code change that created it, which would cause the harness to re-apply the same plan modifications indefinitely.
- **Trigger**: `npm run push` (or `npm run commit -- --auto` followed by `git push`) must automatically:
  1. Delete or reset `.plan-token` if present at project root
  2. Reset `ACTIVE_PLAN.json` status to `PENDING` or clear it
  3. Sync `PROGRESS.md` baseline hash from `git rev-parse HEAD`
- **Enforcement**: This rule is enforced by the `pre-push` Git hook (` .harness/hooks/pre-push`) which runs `consume-token.mjs` to validate and clear external memory state before the push completes.
- **Gotcha Reference**: See `.harness/scripts/consume-token.mjs` for the single-use token revocation logic.

## 5. Mandatory Response Footer (Recency Anchor — NEVER Omit Even in Pure Discussion)
Every single assistant reply—whether code execution or pure architectural Q&A—MUST end with:
> 🧭 **[Harness 狀態]**：<1-line current baseline & gate status>
> 💬 **[你可以直接對我說]**: ①「<top recommended next phrase>」 ｜ ②「<alternative action>」
6. **Protected State & Clean Shell**: Never manually edit `.harness/state/PROGRESS.md`, never prefix CLI calls with `timeout <sec>`, and run `npm run commit:context` directly without wrappers.

## 6. Detected Project Stack
- Runtime: Zero-Dependency Node.js ESM + Deterministic Governance Harness

## 7. Mandatory Execution & Commit Gates
1. **Plan Before Multi-File Edits**: Write `.cartographer/implementation_plan.md` and validate via `npm run validate-plan`.
2. **Verify Before Commit**: Run `npm run verify` (enforces 10 static hygiene gates & `>=80%` core coverage).
3. **Structured Commit & Auto-Gotcha**: Commit via `npm run commit -- --type=<type> --scope=<scope> --summary="..." --why="..." --how="..." --what="..." --verify="..."` (if `--type=fix`, MUST include `--gotcha-rule="..."` to auto-persist into `.harness/state/PROGRESS.md`).
4. **Safe Finish Order**: Run `npm run harness:sync` BEFORE `npm run commit -- --auto`, then run `git push` directly (never run `harness:sync` after committing).
5. **Zero-Intervention Human Docs**: Whenever `commit:context` emits `humanDocBrief`, automatically refresh human-facing docs (`README.md` / `README.zh-TW.md`) following `hciRules` before running `npm run commit -- --auto`.
6. **Protected State & Clean Shell**: Never manually edit `.harness/state/PROGRESS.md`, never prefix CLI calls with `timeout <sec>`, and run `npm run commit:context` directly without wrappers.

## 8. Protected State & Clean Shell
- **Never manually edit** `.harness/state/PROGRESS.md`
- **Never prefix** CLI calls with `timeout <sec>`
- **Always run** `npm run commit:context` directly without wrappers

### Human-Harness Interaction Summary
- **go**: Sync map, prune stale data, load ground-truth state
- **check**: Run verification + timeout audit + 4-arm ablation
- **ship**: Commit context + human doc brief + auto push
- **cloak**: Auto-select Track A/B, emit MCP snippet\n<!-- HARNASS:TOOL-TIPS:START -->> ⚠️ 嚴禁使用 `sed`/`perl` 修改 `.json` 檔案，且嚴禁在 Windows Git Bash 中使用超過 30 行的 `cat << 'EOF'` heredoc 寫入檔案。<!-- HARNASS:TOOL-TIPS:END -->