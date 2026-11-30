#!/usr/bin/env node
// Go Pipeline — Per-step timing with 15s timeout isolation
// Usage: node .harness/scripts/go.mjs [--json]
//       or: npm run go (via human-cli.mjs, which now imports this module)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const STEPS = [
  {
    name: 'Syncing codebase topology & maps',
    script: '.harness/scripts/sync-map.mjs',
// Deep diagnosis steps (opt-in via --deep): extract-runtime + analyze-risks
    timeoutMs: 20000,
  },
  {
    name: 'Probing environment & safe-write validation',
    script: '.harness/scripts/probe-env.mjs',
    timeoutMs: 15000,
  },
  {
    name: 'Pruning cold rules & refreshing progressive L0 index',
    script: '.harness/scripts/rule-metabolism.mjs',
    args: ['--prune'],
    timeoutMs: 30000,
  },
  {
    name: 'Generating ground-truth handoff status',
    script: '.harness/scripts/handoff-pack.mjs',
    timeoutMs: 25000,
  },
];

// Async runner for a single step with timeout
async function runStep(step) {
  const start = performance.now();

  try {
    const scriptPath = path.join(ROOT, step.script);
    const args = step.args || [];

    // Wrap execution with timeout using Promise.race
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Timeout after ${step.timeoutMs}ms`));
      }, step.timeoutMs);
    });

    const execPromise = new Promise((resolve, reject) => {
      try {
        const result = execFileSync(process.execPath, [scriptPath, ...args], {
          cwd: ROOT,
          encoding: 'utf8',
          stdio: 'pipe',
        });
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });

    const output = await Promise.race([execPromise, timeoutPromise]);

    const duration = performance.now() - start;
    const durationMs = Math.round(duration);

    console.log(`[${step.name}: ${durationMs}ms]`);
    console.log(`✅ ${step.name} completed in ${durationMs}ms`);

    return { ok: true, durationMs, output };
  } catch (err) {
    const duration = performance.now() - start;
    const durationMs = Math.round(duration);

    console.log(`⏱️ ${step.name} ⏱️ Timeout/${err.name || 'error'} after ${durationMs}ms (limit: ${step.timeoutMs}ms)`);
    console.log(`   ${err.message || err.stdout || err.stderr || 'Unknown error'}`);

    return { ok: false, durationMs, error: err.message || err.stderr || 'Unknown error' };
  }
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
  const rulesCfg = fs.existsSync('.harness/state/RULES.json') ? JSON.parse(fs.readFileSync('.harness/state/RULES.json', 'utf8')) : {};
  const mvc = shouldTriggerMvcAudit(rulesCfg);
  if (mvc.mvcAuditRequired) console.log('🏛️ [MVC Audit Triggered] Rule count reached a multiple of 5 — Occam\'s Razor review recommended.');
  execFileSync(process.execPath, ['.harness/scripts/audit-wiring.mjs'], { stdio: 'inherit' });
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
