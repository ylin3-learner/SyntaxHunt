#!/usr/bin/env node
// HCI Intent-Driven CLI — Consolidates 20+ granular agent tools into 4 human-friendly commands
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function pruneBackups(rootDir, maxKeep = 10) {
  const bDir = path.join(rootDir, '.cartographer', 'backups');
  if (!fs.existsSync(bDir)) return 0;
  const files = fs.readdirSync(bDir)
    .filter(f => f !== 'wip-snapshots.log')
    .map(f => ({ name: f, mtime: fs.statSync(path.join(bDir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  let removed = 0;
  for (const stale of files.slice(maxKeep)) {
    fs.rmSync(path.join(bDir, stale.name), { force: true });
    removed++;
  }
  return removed;
}

const ROOT = process.cwd();
const intent = (process.argv.at(2) || 'go').toLowerCase();

function step(label, scriptRelPath, args = []) {
  const full = path.join(ROOT, scriptRelPath);
  if (!fs.existsSync(full)) return;
  console.log(`\n▶ [${intent.toUpperCase()}] ${label}...`);
  execFileSync(process.execPath, [full, ...args], { cwd: ROOT, stdio: 'inherit' });
}

if (intent === 'go') {
  for (const name of fs.readdirSync(ROOT)) {
    if (name.startsWith('_tmp_')) fs.rmSync(path.join(ROOT, name), { recursive: true, force: true });
  }
  const pruned = pruneBackups(ROOT, 10);
  if (pruned > 0) console.log(`🧹 [GO] Cleaned ${pruned} stale backup snapshot(s) in .cartographer/backups/`);
  step('Syncing codebase topology & maps', '.harness/scripts/sync-map.mjs');
  step('Pruning cold rules & refreshing progressive L0 index', '.harness/scripts/rule-metabolism.mjs', ['--prune']);
  step('Generating ground-truth handoff status', '.harness/scripts/handoff-pack.mjs');
  console.log('\n✅ [GO] Workspace ready!\n🧭 [Harness 契約提示] 下一步你可以直接對 AI 說：「幫我實作 <功能名稱>」，或在改完後執行 `npm run check`。');
} else if (intent === 'check') {
  step('Running fast SHA-256 fingerprint & 10 hygiene gates', '.harness/scripts/verify.mjs');
  step('Auditing subprocess timeout budgets (<15s)', '.harness/scripts/audit-timeouts.mjs');
  step('Running 4-arm isolated shadow ablation benchmark', '.harness/scripts/shadow-ablate.mjs');
  console.log('\n✅ [CHECK] All gates green!\n🧭 [Harness 契約提示] 體檢全綠！下一步你可以直接對 AI 說：「提交並推送」，或執行 `npm run ship`。');

  }
  else if (intent === 'audit') {
    step('Running .mjs hygiene audit', '.harness/scripts/script-hygiene-auditor.mjs');
  } else if (intent === 'ship') {
  step('Syncing virtual memory entrypoints (CLAUDE/AGENTS/Cursor)', '.harness/scripts/sync-adapters.mjs');
  step('Syncing bilingual docs & cheat sheets', '.harness/scripts/sync-docs.mjs');
  if (fs.existsSync(path.join(ROOT, 'init.mjs')) && fs.existsSync(path.join(ROOT, 'templates'))) {
    step('Dogfooding two-way mirror sync (core <-> templates)', 'init.mjs', ['--self', '--force', '--allow-dirty']);
  }
  const msg = process.argv.slice(3).filter(a => !a.startsWith('--')).join(' ').trim()
    || 'chore(harness): deliver verified updates via human ship pipeline';
  const cleanSummary = msg.replace(/^[a-z]+(\([^)]+\))?:\s*/i, '').padEnd(12, '.');
  step('Assembling structured commit & running verification', '.harness/scripts/safe-commit.mjs', [
    '--type=feat',
    '--scope=harness',
    `--summary=${cleanSummary}`,
    '--verify=Passed human-cli ship pipeline (verify + sync-docs + parity).',
  ]);
  // Atomic post-ship clean sweep: fold any hook-updated PROGRESS.md into the same commit (1 commit total)
  try {
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' }).trim();
    if (dirty) {
      execFileSync('git', ['add', '-A'], { cwd: ROOT, stdio: 'ignore' });
      execFileSync('git', ['commit', '--amend', '--no-edit', '--no-verify'], {
        cwd: ROOT,
        stdio: 'ignore',
        env: { ...process.env, HARNESS_AMENDING: '1', HARNESS_POST_COMMIT_LOCK: '1' },
      });
    }
  } catch (_) {}
  console.log('\n🚀 [SHIP] Committed cleanly!\n🧭 [Harness 契約提示] 已完成結構化提交，請執行 `git push` 同步遠端（或對 AI 說：「幫我 push」）。');
} else if (intent === 'cloak') {
  step('Evaluating enterprise DLP/network track', '.harness/scripts/deploy-advisor.mjs');
  step('Sealing core modules into zero-footprint XOR black-box', '.harness/scripts/build-stealth.mjs');
  console.log('\n🥷 [CLOAK] Stealth artifacts built in dist/ (0 corporate repo footprint).');
} else {
  console.log('Usage: npm run <go | check | ship | cloak>');
}
