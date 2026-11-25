# Skill: /plan (Deterministic Implementation Planning Gate)

Use this workflow before implementing any multi-file change, new state/event, or UI modification.

## Workflow Steps
1. **Blast Radius Discovery**: Run `node .harness/scripts/inject-context.mjs <target-files>` (or MCP `inspect_impact`) to map upstream dependents and impacted tests.
2. **Author `.cartographer/implementation_plan.md`**: Write a structured plan containing:
   - `## Goal` & `## Key Changes` (explicit file paths and function names)
   - Impact analysis summary referencing `inject-context.mjs` / `inspect_impact`
   - New unit/regression test cases for any added state, event, or business logic
   - Deterministic UI acceptance criteria (`data-*`, `aria-*`, or DOM assertions) if touching `.vue`/`.tsx`/`.jsx`
3. **Deterministic Self-Audit**: Run `npm run validate-plan` (or MCP `validate_plan`). If it fails, fix missing sections immediately.
4. **Human-in-the-Loop Hand-Off**: Present a concise 4-bullet summary (`Goal`, `Key Changes`, `Dependencies`, `Verification`) and **STOP** to ask for user confirmation before editing production code.
