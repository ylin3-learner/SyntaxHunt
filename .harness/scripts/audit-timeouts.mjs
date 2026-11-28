#!/usr/bin/env node
// Thin CLI wrapper — Subprocess Timeout Guard & Latency Budget Auditor
import fs from 'node:fs';
import path from 'node:path';
import { auditScriptTimeoutSafety } from '#core/domain/timeout-guard.mjs';

const ROOT = process.cwd();
const scriptsDir = path.join(ROOT, '.harness', 'scripts');
const files = fs.existsSync(scriptsDir)
  ? fs.readdirSync(scriptsDir).filter(f => f.endsWith('.mjs')).sort()
  : [];

const reports = [];
let totalUnguarded = 0;

for (const f of files) {
  const rel = `.harness/scripts/${f}`;
  const src = fs.readFileSync(path.join(scriptsDir, f), 'utf8');
  const rep = auditScriptTimeoutSafety(rel, src, { maxAgentToolBudgetMs: 25000 });
  if (rep.totalSyncCalls > 0) {
    reports.push(rep);
    totalUnguarded += rep.unguardedCalls;
  }
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ totalScriptsChecked: files.length, totalUnguarded, reports }, null, 2));
} else {
  console.log(`## Timeout & Subprocess Guard Audit (${files.length} scripts scanned, ${totalUnguarded} unguarded sync calls)`);
  for (const r of reports.filter(x => x.unguardedCalls > 0)) {
    console.log(`- ⚠️  ${r.file}: ${r.unguardedCalls}/${r.totalSyncCalls} sync calls lack explicit timeout`);
  }
  if (totalUnguarded === 0) {
    console.log('✅ All synchronous subprocess invocations enforce explicit timeout boundaries.');
  }
}
