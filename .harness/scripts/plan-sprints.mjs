#!/usr/bin/env node
// Thin CLI wrapper — Topological Micro-Sprint & Progressive Execution Planner
import fs from 'node:fs';
import path from 'node:path';
import { planTopologicalMicroSprints } from '#core/domain/sprint-planner.mjs';

const ROOT = process.cwd();
const manifestPath = path.join(ROOT, '.cartographer', 'manifest.json');
const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : { files: {} };

const forwardDeps = {};
for (const [f, meta] of Object.entries(manifest.files || {})) {
  forwardDeps[f.replace(/\\/g, '/')] = meta.imports || [];
}

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const targetFiles = args.length > 0
  ? args
  : ['core/domain/sprint-planner.mjs', '.harness/scripts/plan-sprints.mjs', 'core/__tests__/sprint-planner.test.mjs'];

const plan = planTopologicalMicroSprints(targetFiles, forwardDeps, { maxFilesPerBatch: 2 });

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(plan, null, 2));
} else {
  console.log(`## Topological Micro-Sprint Plan (${plan.totalFiles} files -> ${plan.totalSprints} Micro-Sprints)`);
  for (const s of plan.sprints) {
    console.log(`\n### ${s.sprintId} [${s.focusLayer}]`);
    for (const f of s.files) console.log(`- Target: \`${f}\``);
    console.log(`- DoD Gate: \`${s.dodCommand}\``);
  }
}
