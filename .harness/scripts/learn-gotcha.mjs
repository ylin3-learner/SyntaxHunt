#!/usr/bin/env node
// Thin CLI wrapper — Structured bug root-cause & rule persistence with quality gate
import fs from 'node:fs';
import path from 'node:path';
import { appendLearnedGotcha } from '#core/services/memory-manager.mjs';
import { appendTraceSpan } from './trace-logger.mjs';

function getArg(prefix) {
  const found = process.argv.find(a => a.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

const title = getArg('--title=');
const cause = getArg('--cause=');
const rule = getArg('--rule=');
const scope = getArg('--scope=');
const fileRel = getArg('--file=') || '.harness/state/PROGRESS.md';
const jsonOut = process.argv.includes('--json');

const ROOT = process.cwd();
const progressPath = path.resolve(ROOT, fileRel);
const existing = fs.existsSync(progressPath) ? fs.readFileSync(progressPath, 'utf8') : '# Project Handoff & State (PROGRESS.md)\n';

const result = appendLearnedGotcha(existing, { title, cause, rule, scope });
if (result.invalid) {
  if (jsonOut) console.log(JSON.stringify({ ok: false, updated: false, reason: result.reason }));
  else console.error(`❌ [learn-gotcha] ${result.reason}\n   Usage: npm run learn -- --scope=core --title="Concise Title" --cause="Why it failed" --rule="Preventive invariant"`);
  process.exit(1);
}

if (result.updated) {
  fs.mkdirSync(path.dirname(progressPath), { recursive: true });
  fs.writeFileSync(progressPath, result.content, 'utf8');
}

appendTraceSpan(ROOT, { tool: 'learn-gotcha', target: title, exitCode: 0 });

if (jsonOut) {
  console.log(JSON.stringify({ ok: true, updated: result.updated, reason: result.reason, file: fileRel }, null, 2));
} else {
  console.log(`${result.updated ? '✅' : 'ℹ️'} [learn-gotcha] ${result.reason}`);
}


try {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['.harness/scripts/friction-immunity.mjs', '--resolve'], { stdio: 'inherit' });
} catch (_) {}
