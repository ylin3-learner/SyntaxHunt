#!/usr/bin/env node
// Thin CLI wrapper — Implementation Plan Gate validator
import fs from 'node:fs';
import path from 'node:path';
import { validateImplementationPlan } from '#core/services/plan-validator.mjs';

const fileArg = process.argv.find(a => a.startsWith('--file='));
const planFile = fileArg ? fileArg.slice('--file='.length).trim() : '.cartographer/implementation_plan.md';
const jsonOut = process.argv.includes('--json');
const fullPath = path.resolve(process.cwd(), planFile);

if (!fs.existsSync(fullPath)) {
  const msg = `[validate-plan] Plan file not found: ${planFile}`;
  if (jsonOut) console.log(JSON.stringify({ valid: false, error: msg }));
  else console.error(`❌ ${msg}`);
  process.exit(1);
}

const content = fs.readFileSync(fullPath, 'utf8');
const report = validateImplementationPlan(content);

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else if (report.valid) {
  console.log(`✅ [validate-plan] ${report.summary}`);
  for (const w of report.warnings) console.warn(`  ⚠️  ${w}`);
} else {
  console.error(`❌ [validate-plan] ${report.summary}`);
  for (const m of report.missingSections) console.error(`  - ${m}`);
}

process.exit(report.valid ? 0 : 1);
