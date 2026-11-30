#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const hooksDir = path.join(root, '.git', 'hooks');
if (!fs.existsSync(hooksDir)) {
  process.exit(0);
}

const preCommit = [
  '#!/bin/sh',
  '[ "$HARNESS_POST_COMMIT_LOCK" = "1" ] && exit 0',
  'echo "🔒 [Meta-Harness Pre-Commit Gate] Running deterministic verification..."',
  'npm run verify || {',
  '  echo "❌ [BLOCKED] Commit rejected by Meta-Harness verification gate."',
  '  exit 1',
  '}',
  ''
].join('\n');

const prePush = [
  '#!/bin/sh',
  'echo "🛡️ [Meta-Harness Pre-Push Gate] Running full-spectrum audit..."',
  'npm run verify -- --full || {',
  '  echo "❌ [BLOCKED] Push rejected by Meta-Harness full audit gate."',
  '  exit 1',
  '}',
  ''
].join('\n');

fs.writeFileSync(path.join(hooksDir, 'pre-commit'), preCommit, { encoding: 'utf8', mode: 0o755 });
fs.writeFileSync(path.join(hooksDir, 'pre-push'), prePush, { encoding: 'utf8', mode: 0o755 });
console.log('🔒 [Git Hooks] Enforced pre-commit & pre-push physical gates.');
