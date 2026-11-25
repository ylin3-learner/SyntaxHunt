#!/usr/bin/env node
// Thin CLI wrapper — Zero-dependency sandboxed Eval runner & Trace anomaly diagnostics
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createEvalTask } from '#core/domain/models.mjs';
import { evaluateFinalState, diagnoseTraceAnomalies } from '#core/services/eval-engine.mjs';

function walkFiles(baseDir, curDir = baseDir) {
  let results = [];
  if (!fs.existsSync(curDir)) return results;
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.cartographer') continue;
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(walkFiles(baseDir, full));
    } else {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results;
}

function runDiagnostics(rootDir, jsonOut) {
  const traceFile = path.join(rootDir, '.cartographer', 'traces', 'latest.jsonl');
  const spans = fs.existsSync(traceFile)
    ? fs.readFileSync(traceFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
    : [];
  const anomalies = diagnoseTraceAnomalies(spans);

  if (jsonOut) {
    console.log(JSON.stringify({ totalSpans: spans.length, anomalyCount: anomalies.length, anomalies }, null, 2));
  } else {
    console.log(`## Trace Anomaly Diagnostics (${spans.length} spans analyzed)`);
    if (anomalies.length === 0) {
      console.log('✅ No trace anomalies detected.');
    } else {
      for (const a of anomalies) console.warn(`⚠️  [${a.code}] Step #${a.step}: ${a.detail}`);
    }
  }
  process.exit(0);
}

function runSandboxedEvals(rootDir, jsonOut) {
  const evalsDir = path.join(rootDir, '.harness', 'evals');
  const taskFiles = fs.existsSync(evalsDir)
    ? fs.readdirSync(evalsDir).filter(f => f.endsWith('.json')).sort()
    : [];

  const rawTasks = [];
  for (const tf of taskFiles) {
    const parsed = JSON.parse(fs.readFileSync(path.join(evalsDir, tf), 'utf8'));
    if (Array.isArray(parsed)) rawTasks.push(...parsed);
    else rawTasks.push(parsed);
  }

  const reports = [];
  for (const raw of rawTasks) {
    const task = createEvalTask(raw);
    const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-eval-'));
    try {
      // Seed fixture files into isolated sandbox
      for (const [relFile, content] of Object.entries(task.fixtureSetup || {})) {
        const dest = path.join(sandbox, relFile);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, String(content), 'utf8');
      }
      const files = walkFiles(sandbox);
      const fileContents = {};
      for (const f of files) {
        if (/\.(?:mjs|js|ts|tsx|vue|jsx|json|md)$/.test(f)) {
          fileContents[f] = fs.readFileSync(path.join(sandbox, f), 'utf8');
        }
      }
      const report = evaluateFinalState(task, {
        files,
        fileContents,
        passedGates: raw.simulatedPassedGates || ['verify'],
        stepCount: raw.simulatedSteps || 1,
      });
      reports.push(report);
    } finally {
      fs.rmSync(sandbox, { recursive: true, force: true });
    }
  }

  const passedCount = reports.filter(r => r.passed).length;
  const overallRate = reports.length === 0 ? 100 : Math.round((passedCount / reports.length) * 100);

  if (jsonOut) {
    console.log(JSON.stringify({ total: reports.length, passed: passedCount, passRate: overallRate, reports }, null, 2));
  } else {
    console.log(`## Eval Harness Benchmark (${passedCount}/${reports.length} passed | ${overallRate}%)`);
    for (const r of reports) {
      console.log(`${r.passed ? '✅' : '❌'} [${r.taskId}] Pass Rate: ${r.passRate}%`);
      for (const a of r.assertions.filter(x => !x.passed)) console.error(`   - ${a.message}`);
    }
  }
  process.exit(passedCount === reports.length ? 0 : 1);
}

const ROOT = process.cwd();
const JSON_OUT = process.argv.includes('--json');
if (process.argv.includes('--diagnose')) {
  runDiagnostics(ROOT, JSON_OUT);
} else {
  runSandboxedEvals(ROOT, JSON_OUT);
}
