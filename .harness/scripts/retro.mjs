#!/usr/bin/env node
/** 
 * .harness/scripts/retro.mjs - 強制結構化覆盤腳本
 * 
 * Purpose: Force agent to perform structured retro reflection before task completion.
 * Registers as "harness:retro" command.
 * 
 * Usage: npm run harness:retro -- --goal="..." --friction="..." --prevention="..."
 * 
 * Deterministic validation:
 *   - --goal, --friction, --prevention must all exist
 *   - --friction and --prevention must each be >= 15 characters
 *   - On validation pass: append JSON to RETRO.jsonl, create .retro-done marker
 *   - On verification: consume-token.mjs checks .retro-done exists before consuming .plan-token
 */

import { argv } from 'node:process';
import { writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const PROJECT_ROOT = resolve(process.cwd());
const RETRO_JSONL_PATH = resolve(PROJECT_ROOT, '.harness', 'state', 'RETRO.jsonl');
const RETRO_DONE_PATH = resolve(PROJECT_ROOT, '.harness', 'state', '.retro-done');
const PLAN_TOKEN_PATH = resolve(PROJECT_ROOT, '.plan-token');
const ACTIVE_PLAN_PATH = resolve(PROJECT_ROOT, '.harness', 'state', 'ACTIVE_PLAN.json');

// Parse CLI arguments
const args = argv.slice(2);
let goal, friction, prevention;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--goal' && i + 1 < args.length) {
    goal = args[++i];
  } else if (args[i] === '--friction' && i + 1 < args.length) {
    friction = args[++i];
  } else if (args[i] === '--prevention' && i + 1 < args.length) {
    prevention = args[++i];
  }
}

// Deterministic validation: all three parameters must exist
if (!goal || !friction || !prevention) {
  console.error('❌ Missing required parameters: --goal, --friction, and --prevention are all required.');
  process.exit(1);
}

// Validation: --friction and --prevention must each be >= 15 characters
if (friction.length < 15) {
  console.error(`❌ --friction must be at least 15 characters (got ${friction.length}): "${friction}"`);
  process.exit(1);
}

if (prevention.length < 15) {
  console.error(`❌ --prevention must be at least 15 characters (got ${prevention.length}): "${prevention}"`);
  process.exit(1);
}

// Validation passed - append structured JSON with timestamp to RETRO.jsonl
const retroEntry = JSON.stringify({
  goal,
  friction,
  prevention,
  timestamp: new Date().toISOString(),
  completedAt: new Date().toISOString()
});

appendFileSync(RETRO_JSONL_PATH, retroEntry + '\n', 'utf8');

// Create .retro-done marker file
writeFileSync(RETRO_DONE_PATH, '', 'utf8');

console.log('✅ Retro reflection completed and logged.');
console.log(`   Goal: ${goal.substring(0, Math.min(40, goal.length))}${goal.length > 40 ? '...' : ''}`);
console.log(`   Friction: ${friction.length} chars`);
console.log(`   Prevention: ${prevention.length} chars`);
console.log(`   Logged to: .harness/state/RETRO.jsonl`);
console.log(`   Marker: .harness/state/.retro-done`);

// Exit successfully

try {
  const { execFileSync } = await import('node:child_process');
  execFileSync(process.execPath, ['.harness/scripts/friction-immunity.mjs', '--resolve'], { stdio: 'inherit' });
} catch (_) {}

process.exit(0);