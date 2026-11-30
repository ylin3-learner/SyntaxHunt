#!/usr/bin/env node
// Thin CLI wrapper — Virtual Memory Page-Table Projection with Progressive Disclosure Index
import fs from 'node:fs';
import path from 'node:path';

function buildProgressiveRuleTable(rootDir) {
  const scoresPath = path.join(rootDir, '.harness', 'state', 'rule-scores.json');
  const rulesDir = path.join(rootDir, '.clinerules');
  let rows = [];

  if (fs.existsSync(scoresPath)) {
    try {
      const state = JSON.parse(fs.readFileSync(scoresPath, 'utf8'));
      rows = Object.values(state.rules || {}).sort((a, b) => (b.score || 0) - (a.score || 0));
    } catch (_) {}
  }

  if (rows.length === 0 && fs.existsSync(rulesDir)) {
    for (const f of fs.readdirSync(rulesDir).filter(n => n.endsWith('.md')).sort()) {
      const raw = fs.readFileSync(path.join(rulesDir, f), 'utf8');
      const heading = raw.split(/\r?\n/).find(l => l.trim().startsWith('#'))?.replace(/^#+\s*/, '') || f;
      rows.push({
        filePath: `.clinerules/${f}`,
        tokenCost: Math.max(1, Math.ceil(Buffer.byteLength(raw, 'utf8') / 4)),
        score: 0,
        summary: heading.slice(0, 90),
      });
    }
  }

  if (rows.length === 0) return '- (No active rules in `.clinerules/`)';
  return rows.map(r => `- \`${r.filePath}\` (~${r.tokenCost} tok | vitality: ${r.score ?? 0}) — ${r.summary}`).join('\n');
}

export function syncAgentAdapters(rootDir = process.cwd()) {
  const stackFile = path.join(rootDir, '.clinerules', '03-project-stack.md');
  const stackSummary = fs.existsSync(stackFile)
    ? fs.readFileSync(stackFile, 'utf8').split(/\r?\n/).filter(l => l.startsWith('- ')).slice(0, 4).join('\n')
    : '- Runtime: Zero-Dependency Node.js ESM + Deterministic Governance Harness';

  const progressiveIndex = buildProgressiveRuleTable(rootDir);

  const virtualPageTable = [
    '<!-- AUTO-GENERATED VIRTUAL MEMORY POINTER — DO NOT EDIT DIRECTLY -->',
    '<!-- Physical Source of Truth: .clinerules/, .harness/state/PROGRESS.md, .cartographer/PROJECT_MAP.md -->',
    '# Agentic Governance Control Plane (Virtual Memory Projection)',
    '',
    'This repository is governed by **agentic-governance-harness** (Zero-Dependency Meta-Harness).',
    'Use **Progressive Disclosure**: inspect the L0 index below and load full pages only on demand:',
    '',
    '## 0. Human-Harness Interaction Contract (Mandatory Affordance Rule)',
    '- **The Contract**: The human never memorizes CLI flags; in return, **YOU MUST end every response with a 3-line Human Next-Step Prompt Card** so the human always knows what to say next:',
    '  > 🧭 **[Harness 狀態]**：<一句話說明目前進度與綠燈狀態>',
    '  > 💬 **[你可以直接對我說]**：①「<最推薦的下一步自然語言短語>」 ｜ ②「<替代選項，例如：體檢並提交推送>」',
    '',
    '## 0. Zero-Memorization Autonomous Reflexes (Human Speaks Natural Language Only)',
    '- **On Session Start / "開工" / `go`**: Silently run `npm run go` first to sync map, prune stale backups/cold rules, and load ground-truth state.',
    '- **On Multi-File Task Request**: Silently run `npm run plan:sprints -- <files>` and `npm run validate-plan` before editing code (never ask human to run planning scripts).',
    '- **On Verification / "體檢" / `check`**: Silently run `npm run check` (SHA-256 verify + timeout audit + 4-arm ablation).',
    '- **On "commit and push" / "提交推送" / `ship`**: Automatically execute `npm run commit:context` -> apply `humanDocBrief` doc updates if emitted -> run `npm run commit -- --auto` -> run `git push`.',
    '- **On Enterprise Stealth / "公司隱形版" / `cloak`**: Run `npm run cloak` to auto-select Track A/B and emit the global MCP snippet.',
    '',
    '## 1. Progressive Rule Directory (L0 Index — Load On Demand)',
    progressiveIndex,
    '',
    '## 2. Physical Memory Page Table',
    '- **Codebase Topology & Aggregate Roots**: Read `.cartographer/PROJECT_MAP.md` (or run `node .harness/scripts/inject-context.mjs <files>`)',
    '- **Active Baseline & Learned Gotchas**: Read `.harness/state/PROGRESS.md`',
    '- **Workflow Playbooks (Skills)**: Load `.clinerules/skills/{onboard,plan,sprint,eval,handoff}/SKILL.md` on demand',
    '',
    '## 3. Detected Project Stack',
    stackSummary,
    '',
    '## 4. Mandatory Execution & Commit Gates',
    '1. **Plan Before Multi-File Edits**: Write `.cartographer/implementation_plan.md` and validate via `npm run validate-plan`.',
    '2. **Verify Before Commit**: Run `npm run verify` (enforces 10 static hygiene gates & `>=80%` core coverage).',
    '3. **Structured Commit & Auto-Gotcha**: Commit via `npm run commit -- --type=<type> --scope=<scope> --summary="..." --why="..." --how="..." --what="..." --verify="..."` (if `--type=fix`, MUST include `--gotcha-rule="..."` to auto-persist into `.harness/state/PROGRESS.md`).',
    '4. **Safe Finish Order**: Run `npm run harness:sync` BEFORE `npm run commit -- --auto`, then run `git push` directly (never run `harness:sync` after committing).',
    '5. **Zero-Intervention Human Docs**: Whenever `commit:context` emits `humanDocBrief`, automatically refresh human-facing docs (`README.md` / `README.zh-TW.md`) following `hciRules` before running `npm run commit -- --auto`.',
    '6. **Protected State & Clean Shell**: Never manually edit `.harness/state/PROGRESS.md`, never prefix CLI calls with `timeout <sec>`, and run `npm run commit:context` directly without wrappers.',
    '',
    '## 5. Mandatory Response Footer (Recency Anchor — NEVER Omit Even in Pure Discussion)',
    'Every single assistant reply—whether code execution or pure architectural Q&A—MUST end with:',
    '> 🧭 **[Harness 狀態]**：<1-line current baseline & gate status>',
    '> 💬 **[你可以直接對我說]**：①「<top recommended next phrase>」 ｜ ②「<alternative action>」',
    '6. **Protected State & Clean Shell**: Never manually edit `.harness/state/PROGRESS.md`, never prefix CLI calls with `timeout <sec>`, and run `npm run commit:context` directly without wrappers.',
    '',
  ].join('\n');

  fs.writeFileSync(path.join(rootDir, 'CLAUDE.md'), virtualPageTable, 'utf8');
  fs.writeFileSync(path.join(rootDir, 'AGENTS.md'), virtualPageTable, 'utf8');

  const cursorDir = path.join(rootDir, '.cursor', 'rules');
  fs.mkdirSync(cursorDir, { recursive: true });
  const cursorMdc = [
    '---',
    'description: Agentic Governance Control Plane & Virtual Memory Page Table',
    'globs: ["**/*"]',
    'alwaysApply: true',
    '---',
    '',
    virtualPageTable,
  ].join('\n');
  fs.writeFileSync(path.join(cursorDir, 'harness.mdc'), cursorMdc, 'utf8');

  return ['CLAUDE.md', 'AGENTS.md', '.cursor/rules/harness.mdc'];
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('sync-adapters.mjs')) {
  const projected = syncAgentAdapters(process.cwd());
  console.log(`[sync-adapters] Projected virtual memory entrypoints: ${projected.join(', ')}`);
}
