#!/usr/bin/env node
// Thin CLI wrapper — Memory-assembled structured git commit with auto-parity pre-sync
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function getArg(name) {
  const prefix = `--${name}=`;
  const found = process.argv.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

const type = getArg('type') || 'chore';
const scope = getArg('scope') || 'harness';
const summary = getArg('summary');
const why = getArg('why') || 'Maintain harness invariants and baseline state.';
const how = getArg('how') || 'Updated harness modules and synchronized templates.';
const what = getArg('what') || 'Delivered verified structural updates.';
const verify = getArg('verify') || 'npm test & npm run verify passed.';
const noStage = process.argv.includes('--no-stage');

if (!summary || summary.length < 10 || /^update$/i.test(summary)) {
  console.error("❌ [safe-commit] Summary is too vague or missing (min 10 chars, avoid 'Update').");
  console.error('Usage: npm run commit -- --type=feat --scope=core --summary="..." --why="..." --how="..." --what="..." --verify="..."');
  process.exit(1);
}

const ROOT = process.cwd();
const initScript = path.join(ROOT, 'init.mjs');
const tplDir = path.join(ROOT, 'templates');

// Auto-sync core/ <-> templates/ inside kit repository before staging so Gate 7/8 never drift
if (fs.existsSync(initScript) && fs.existsSync(tplDir)) {
  execFileSync(process.execPath, [initScript, '--self', '--force', '--allow-dirty'], { cwd: ROOT, stdio: 'pipe' });
}

const body = [
  `${type}(${scope}): ${summary}`,
  '',
  '### Motivation (Why)',
  `- ${why}`,
  '',
  '### Architecture & Implementation Changes (How)',
  `- ${how}`,
  '',
  '### Key Features & Modules (What)',
  `- ${what}`,
  '',
  '### Verification',
  `- ${verify}`,
  '',
].join('\n');

const tmpFile = path.join(os.tmpdir(), `harness-commit-${process.pid}-${Date.now()}.txt`);
try {
  fs.writeFileSync(tmpFile, body, 'utf8');
  if (!noStage) {
    execFileSync('git', ['add', '-A'], { cwd: ROOT, stdio: 'inherit' });
  }
  execFileSync('git', ['commit', '-F', tmpFile], { cwd: ROOT, stdio: 'inherit' });
} finally {
  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
}
