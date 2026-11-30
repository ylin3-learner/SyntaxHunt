#!/usr/bin/env node
// Go Pipeline — Per-step timing with 15s timeout isolation
// Usage: node .harness/scripts/go.mjs [--json]
//       or: npm run go (via human-cli.mjs, which now imports this module)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveHarnessPaths } from './lib/paths.mjs';

const paths = resolveHarnessPaths();
const ROOT = paths.projectRoot;
const STEPS = [
  {
    name: 'Syncing codebase topology & maps',
    script: 'sync-map.mjs',
// Deep diagnosis steps (opt-in via --deep): extract-runtime + analyze-risks
    timeoutMs: 20000,
  },
  {
    name: 'Probing environment & safe-write validation',
    script: 'probe-env.mjs',
    timeoutMs: 15000,
  },
  {
    name: 'Pruning cold rules & refreshing progressive L0 index',
    script: 'rule-metabolism.mjs',
    args: ['--prune'],
    timeoutMs: 30000,
  },
  {
    name: 'Generating ground-truth handoff status',
    script: 'handoff-pack.mjs',
    timeoutMs: 25000,
  },
];

// Async runner for a single step with timeout — uses spawn for proper process killing
async function runStep(step) {
  const start = performance.now();

  return new Promise((resolve) => {
    const scriptPath = path.join(paths.scriptsDir, step.script);
    const args = step.args || [];

    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => { stdout += data.toString(); });
    child.stderr.on('data', (data) => { stderr += data.toString(); });

    const timeoutHandle = setTimeout(() => {
      child.kill('SIGTERM');
      setTimeout(() => child.kill('SIGKILL'), 1000);
    }, step.timeoutMs);

    child.on('close', (code, signal) => {
      clearTimeout(timeoutHandle);
      const durationMs = Math.round(performance.now() - start);

      if (signal === 'SIGTERM' || signal === 'SIGKILL') {
        console.log(`⏱️ ${step.name} ⏱️ Timeout after ${durationMs}ms (limit: ${step.timeoutMs}ms)`);
        resolve({ ok: false, durationMs, error: `Timeout after ${step.timeoutMs}ms` });
        return;
      }

      if (code === 0) {
        console.log(`[${step.name}: ${durationMs}ms]`);
        console.log(`✅ ${step.name} completed in ${durationMs}ms`);
        resolve({ ok: true, durationMs, output: stdout });
      } else {
        console.log(`⏱️ ${step.name} ⏱️ Exit code ${code} after ${durationMs}ms`);
        console.log(`   ${stderr || stdout || 'Unknown error'}`);
        resolve({ ok: false, durationMs, error: stderr || stdout || `Exit code ${code}` });
      }
    });

    child.on('error', (err) => {
      clearTimeout(timeoutHandle);
      const durationMs = Math.round(performance.now() - start);
      console.log(`⏱️ ${step.name} ⏱️ Error after ${durationMs}ms: ${err.message}`);
      resolve({ ok: false, durationMs, error: err.message });
    });
  });
}

// Run all steps sequentially
async function runPipeline() {
  const jsonOut = process.argv.includes('--json');
  const startTime = performance.now();
  const results = [];

  for (const step of STEPS) {
    console.log(`▶ ${step.name}...`);
    const result = await runStep(step);
    results.push({ step: step.name, ...result });
    console.log('');
  }

  const totalDuration = Math.round(performance.now() - startTime);

  if (jsonOut) {
    console.log(JSON.stringify({ totalDurationMs: totalDuration, steps: results }, null, 2));
  } else {
    console.log('✅ Go Pipeline Complete');
    console.log(`🕐 Total duration: ${totalDuration}ms`);
    console.log('');
    // Summary of step results
    const failed = results.filter(r => !r.ok);
    if (failed.length > 0) {
      console.log(`⚠️ ${failed.length} step(s) failed:`);
      failed.forEach(r => {
        console.log(`   - ${r.step}: ${r.error || 'failed'}`);
      });
    } else {
      console.log('💡 All steps completed successfully!');
      console.log('🧭 [Harness 契約提示] 下一步你可以直接對 AI 說：「幫我實作 <功能名稱>」，或在改完後執行 `npm run check`。');
    }
  }
}

// Entry point
runPipeline().catch(err => {
  console.error('❌ Go pipeline fatal error:', err);
  process.exit(1);
});

// Auto-check MVC Occam's Razor trigger & self-wiring status on cold start
try {
  const rulesPath = path.join(paths.stateDir, 'RULES.json');
  const rulesCfg = fs.existsSync(rulesPath) ? JSON.parse(fs.readFileSync(rulesPath, 'utf8')) : {};
  const mvc = shouldTriggerMvcAudit(rulesCfg);
  if (mvc.mvcAuditRequired) console.log('🏛️ [MVC Audit Triggered] Rule count reached a multiple of 5 — Occam\'s Razor review recommended.');
  execFileSync(process.execPath, [path.join(paths.scriptsDir, 'audit-wiring.mjs')], { stdio: 'inherit' });
} catch (_) {}


// --- Cold-Start Residual Radar: Surface attention spike only when dirty delta exists ---
try {
  const statusOut = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  const dirtyFiles = statusOut ? statusOut.split('\n').map(l => l.slice(3).trim()) : [];
  if (dirtyFiles.length === 0) {
    console.log('🟢 [Cold-Start Residual = 0] Clean baseline. Focus 100% on user intent.');
  } else {
    console.log([
      `⚡ [Cold-Start Attention Spike] 偵測到 ${dirtyFiles.length} 個未提交殘差檔案：`,
      `   👉 異動焦點：${dirtyFiles.slice(0, 6).join(', ')}`,
      `   👉 必讀快照參照：請先核對 .cartographer/HANDOFF.md 與 .cartographer/PROJECT_MAP.md 再繼續執行！`
    ].join('\n'));
  }
} catch (_) {}


// --- Ecosystem Adapter Gap Radar: Detect missing language adapters in core/adapters/ ---
try {
  const exts = { python: 0, go: 0, rust: 0 };
  function scanLang(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', '.harness', '.cartographer', 'templates', 'core'].includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) scanLang(full);
      else if (e.name.endsWith('.py')) exts.python++;
      else if (e.name.endsWith('.go')) exts.go++;
      else if (e.name.endsWith('.rs')) exts.rust++;
    }
  }
  scanLang(ROOT);
  for (const [lang, count] of Object.entries(exts)) {
    const adapterFile = path.join(ROOT, 'core', 'adapters', `${lang}.adapter.mjs`);
    if (count >= 2 && !fs.existsSync(adapterFile)) {
      console.log([
        `🧬 [Ecosystem Residual Spike] 偵測到 ${lang.toUpperCase()} 專案環境 (${count} files)，但缺少 core/adapters/${lang}.adapter.mjs！`,
        `   👉 請參照 core/adapters/web-ts.adapter.mjs 契約（輸出 { filePath, parser, imports, exports, branchCount }），`,
        `   👉 執行 audit_plan 核准後，自動補上約 50 行的 ${lang}.adapter.mjs 以解鎖全量拓撲品味分析！`
      ].join('\n'));
    }
  }
} catch (_) {}
