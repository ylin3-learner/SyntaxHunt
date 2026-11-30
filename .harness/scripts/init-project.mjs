#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const targetDir = process.argv[2];
if (!targetDir) {
  console.error('Usage: node .harness/scripts/init-project.mjs <target-project-dir>');
  process.exit(1);
}

const sourceRoot = process.cwd();
const destRoot = path.resolve(targetDir);

if (!fs.existsSync(destRoot)) {
  fs.mkdirSync(destRoot, { recursive: true });
}

const copyDirs = ['.harness', 'core'];
for (const dir of copyDirs) {
  const src = path.join(sourceRoot, dir);
  const dst = path.join(destRoot, dir);
  if (fs.existsSync(src)) {
    fs.cpSync(src, dst, { recursive: true });
  }
}

const agentsSrc = path.join(sourceRoot, 'AGENTS.md');
if (fs.existsSync(agentsSrc)) {
  fs.copyFileSync(agentsSrc, path.join(destRoot, 'AGENTS.md'));
}

const profilePath = path.join(destRoot, '.harness', 'state', 'harness.profile.json');
const defaultProfile = {
  mode: 'project',
  projectName: path.basename(destRoot),
  protectedPaths: ['src/', 'app/'],
  forbiddenPatterns: [],
  testPathRule: 'tests/'
};

fs.mkdirSync(path.dirname(profilePath), { recursive: true });
fs.writeFileSync(profilePath, JSON.stringify(defaultProfile, null, 2) + '\n', 'utf8');


const destHooksDir = path.join(destRoot, '.git', 'hooks');
if (fs.existsSync(destHooksDir)) {
  const preCommit = '#!/bin/sh\nnpm run verify || exit 1\n';
  const prePush = '#!/bin/sh\nnpm run verify -- --full || exit 1\n';
  fs.writeFileSync(path.join(destHooksDir, 'pre-commit'), preCommit, { encoding: 'utf8', mode: 0o755 });
  fs.writeFileSync(path.join(destHooksDir, 'pre-push'), prePush, { encoding: 'utf8', mode: 0o755 });
  console.log('[Harness Init] Installed pre-commit & pre-push physical gates in target repo.');
}

console.log(`[Harness Init] Successfully initialized project mode in: ${destRoot}`);
