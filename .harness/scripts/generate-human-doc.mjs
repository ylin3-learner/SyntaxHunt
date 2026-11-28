#!/usr/bin/env node
// Thin CLI wrapper — Cross-Domain Human-Friendly Doc Generator & LLM Context Brief
import fs from 'node:fs';
import path from 'node:path';
import { buildHumanDocBlueprint } from '#core/domain/human-doc-composer.mjs';

const ROOT = process.cwd();
const pkgPath = path.join(ROOT, 'package.json');
const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : {};

const scripts = pkg.scripts || {};
const candidateKeys = ['go', 'check', 'ship', 'cloak', 'dev', 'start', 'test', 'build'].filter(k => scripts[k]);

const intentCommands = candidateKeys.slice(0, 4).map(k => ({
  intent: k.toUpperCase(),
  terminalCmd: `npm run ${k}`,
  aiChatTrigger: k,
  outcome: `Executes \`${scripts[k]}\``,
}));

const manifestPath = path.join(ROOT, '.cartographer', 'manifest.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { files: {} };
const deepRows = Object.keys(manifest.files || {}).filter(f => !f.startsWith('templates/'));

const blueprint = buildHumanDocBlueprint({
  projectName: pkg.name || path.basename(ROOT),
  oneLiner: pkg.description || '',
  intentCommands,
  deepInventoryRows: deepRows,
  lang: process.argv.includes('--en') ? 'en' : 'zh-TW',
});

if (process.argv.includes('--brief') || process.argv.includes('--json')) {
  console.log(JSON.stringify(blueprint.llmWritingBrief, null, 2));
} else {
  console.log(blueprint.markdownSkeleton);
}
