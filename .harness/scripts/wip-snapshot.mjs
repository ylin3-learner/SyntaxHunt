#!/usr/bin/env node
// Silent non-intrusive Git object snapshot (never modifies working tree or stash list)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function saveWipSnapshot(rootDir = process.cwd(), label = 'auto') {
  try {
    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: rootDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    if (!dirty) return null;
    const sha = execFileSync('git', ['stash', 'create'], { cwd: rootDir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
    if (!sha) return null;
    const logDir = path.join(rootDir, '.cartographer', 'backups');
    fs.mkdirSync(logDir, { recursive: true });
    const entry = `${new Date().toISOString()} | ${label} | ${sha}\n`;
    fs.appendFileSync(path.join(logDir, 'wip-snapshots.log'), entry, 'utf8');
    return sha;
  } catch (_) {
    return null;
  }
}

if ((process.argv[1] || '').endsWith('wip-snapshot.mjs')) {
  const sha = saveWipSnapshot(process.cwd(), 'cli');
  console.log(sha ? `[wip-snapshot] Saved anonymous Git object snapshot: ${sha}` : '[wip-snapshot] Working tree clean, skipped.');
}
