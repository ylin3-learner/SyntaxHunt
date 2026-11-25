# Skill: /eval (Sandboxed Benchmark & Trace Anomaly Diagnostics)

Use this workflow after modifying `.clinerules/`, `.harness/` scripts, or whenever debugging repeated tool failures.

## Workflow Steps
1. **Run Baseline Eval Suite**: Execute `npm run eval` (or MCP `run_eval`) to verify all sandboxed architectural benchmark tasks achieve a 100% pass rate.
2. **Diagnose Execution Trace**: Execute `npm run eval:diagnose` (or MCP `run_eval` with `diagnose: true`) to scan `.cartographer/traces/latest.jsonl` for anomalies:
   - `TOOL_THRASHING`: Repeated identical failures (>= 3x) — stop guessing and inspect root cause.
   - `BLIND_SEARCH`: > 3 searches before running `inject-context.mjs` — run impact analysis first.
   - `GATE_BYPASS`: Attempting completion/handoff without a passing `verify` run.
   - `STEP_BLOAT`: Exceeding `maxSteps` budget — decompose task into smaller micro-sprints.
3. **Remediate & Clear**: Fix any flagged regression or workflow anti-pattern, then reset trace log via `node .harness/scripts/trace-logger.mjs clear` before starting a clean sprint.
