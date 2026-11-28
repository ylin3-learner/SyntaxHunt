#!/usr/bin/env node
// Reverse Artifact Writer Tracer & Hook Re-Entrancy Conflict Auditor (Zero-Dependency)
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

export function traceArtifactWriters(target = 'PROGRESS.md') {
  const searchDirs = ['.harness/hooks', '.harness/scripts', 'core'];
  const hits = [];
  function scan(dir) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (entry.name === '__tests__') continue;
      const full = path.join(abs, entry.name);
      const rel = path.posix.join(dir, entry.name);
      if (entry.isDirectory()) scan(rel);
      else {
        const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (line.includes(target)) hits.push({ file: rel, line: idx + 1, text: line.trim() });
        });
      }
    }
  }
  for (const d of searchDirs) scan(d);
  return hits;
}

export function auditHookReentrancy(rootDir = ROOT) {
  const errors = [];
  const hooksDir = path.join(rootDir, '.harness', 'hooks');
  const gitHooksDir = path.join(rootDir, '.git', 'hooks');
  if (!fs.existsSync(hooksDir)) return errors;

  const hookFiles = fs.readdirSync(hooksDir).filter(f => !f.endsWith('.sample'));
  let amendWriters = 0;

  for (const h of hookFiles) {
    const srcPath = path.join(hooksDir, h);
    if (!fs.statSync(srcPath).isFile()) continue;
    const src = fs.readFileSync(srcPath, 'utf8');

    // 檢查 1：任何使用 --amend 的 Hook 必須在頂部具備早期短路鎖，且不得重複出現多個 --amend
    const amendCount = (src.match(/--amend/g) || []).length;
    if (amendCount > 0) {
      amendWriters++;
      if (amendCount > 1) {
        errors.push(`[Hook Forensics] .harness/hooks/${h} contains ${amendCount} '--amend' blocks (causes double-commit race).`);
      }
      const headLines = src.split(/\r?\n/).slice(0, 5).join('\n');
      if (!headLines.includes('HARNESS_AMENDING') && !headLines.includes('HARNESS_POST_COMMIT_LOCK')) {
        errors.push(`[Hook Forensics] .harness/hooks/${h} uses '--amend' without top-of-file early-exit recursion lock.`);
      }
    }

    // 檢查 2：確認 .git/hooks/<hook> 與 .harness/hooks/<hook> 保持同步（若處於 Git 倉庫中）
    const activeHookPath = path.join(gitHooksDir, h);
    if (fs.existsSync(gitHooksDir) && fs.existsSync(activeHookPath)) {
      const activeSrc = fs.readFileSync(activeHookPath, 'utf8');
      if (src.replace(/\r\n/g, '\n') !== activeSrc.replace(/\r\n/g, '\n')) {
        errors.push(`[Hook Parity] .git/hooks/${h} is out of sync with .harness/hooks/${h}. Run init.mjs --self.`);
      }
    }
  }

  // 檢查 3：CLI 層 safe-commit.mjs 不得與 post-commit 同時執行 --amend
  const safeCommitPath = path.join(rootDir, '.harness', 'scripts', 'safe-commit.mjs');
  if (amendWriters > 0 && fs.existsSync(safeCommitPath)) {
    const scSrc = fs.readFileSync(safeCommitPath, 'utf8');
    if (scSrc.includes("'--amend'") || scSrc.includes('"--amend"')) {
      errors.push('[Hook Forensics] safe-commit.mjs and post-commit hook both invoke --amend (causes duplicate SHA mutation).');
    }
  }

  return errors;
}

if ((process.argv.at(1) || '').endsWith('trace-writers.mjs')) {
  if (process.argv.includes('--diagnose-hooks')) {
    const errs = auditHookReentrancy(ROOT);
    if (errs.length === 0) {
      console.log('✅ [Hook Forensics] Zero re-entrancy collisions, single atomic amend lock, and .git/hooks parity verified.');
    } else {
      for (const e of errs) console.error('❌ ' + e);
      process.exit(1);
    }
  } else {
    const target = process.argv.at(2) || 'PROGRESS.md';
    const hits = traceArtifactWriters(target);
    if (process.argv.includes('--json')) console.log(JSON.stringify({ target, totalHits: hits.length, hits }, null, 2));
    else {
      console.log(`## Reverse Reference Trace for "${target}" (${hits.length} hits)`);
      for (const h of hits) console.log(`- ${h.file}:${h.line} -> ${h.text}`);
    }
  }
}
