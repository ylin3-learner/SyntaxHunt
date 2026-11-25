#!/usr/bin/env node
// Thin CLI wrapper — Auto-settle bug root causes into PROGRESS.md Learned Gotchas
import fs from 'node:fs';
import path from 'node:path';
import { appendLearnedGotcha } from '#core/services/memory-manager.mjs';
import { appendTraceSpan } from './trace-logger.mjs';

function getArg(prefix) {
  const found = process.argv.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

const title = getArg('--title=');
const rule = getArg('--rule=');
const fileRel = getArg('--file=') || '.harness/state/PROGRESS.md';
const jsonOut = process.argv.includes('--json');

if (!title || !rule) {
  console.error('Usage: npm run learn -- --title="Short Title" --rule="Root cause and preventive invariant"');
  process.exit(1);
}

const ROOT = process.cwd();
const progressPath = path.resolve(ROOT, fileRel);
const existing = fs.existsSync(progressPath) ? fs.readFileSync(progressPath, 'utf8') : '# Project Handoff & State (PROGRESS.md)\n';

const result = appendLearnedGotcha(existing, { title, rule });
if (result.updated) {
  fs.writeFileSync(progressPath, result.content, 'utf8');
}

appendTraceSpan(ROOT, { tool: 'learn-gotcha', target: title, exitCode: 0 });

if (jsonOut) {
  console.log(JSON.stringify({ ok: true, updated: result.updated, reason: result.reason, file: fileRel }, null, 2));
} else {
  console.log(`${result.updated ? '✅' : 'ℹ️'} [learn-gotcha] ${result.reason}`);
}
