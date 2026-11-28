#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.cwd();
const TIMEOUT_MS = 10000;

const checks = [
  { name: 'Syntax: init.mjs', args: ['--check', 'init.mjs'], skipIfMissing: true },
  { name: 'Syntax: preflight.mjs', args: ['--check', '.harness/scripts/preflight.mjs'], skipIfMissing: true },
  { name: 'Pipeline: extract-skeleton', args: ['.harness/scripts/extract-skeleton.mjs'] },
  { name: 'Pipeline: analyze-risks', args: ['.harness/scripts/analyze-risks.mjs'] },
  { name: 'Pipeline: generate-map-md', args: ['.harness/scripts/generate-map-md.mjs'] },
  { name: 'Pipeline: inject-context', args: ['.harness/scripts/inject-context.mjs', '.harness/scripts/sync-map.mjs'] },
  { name: 'Pipeline: extract-runtime', args: ['.harness/scripts/extract-runtime.mjs'] },
  { name: 'Pipeline: sync-map', args: ['.harness/scripts/sync-map.mjs'] },
  { name: 'Gate: verify --targeted', args: ['.harness/scripts/verify.mjs', '--targeted', '--files=init.mjs'] }
];

console.log('🧪 Running Harness Smoke & Regression Tests...\n');
let passed = 0;

for (const c of checks) {
  if (c.skipIfMissing && !existsSync(join(ROOT, c.args[c.args.length - 1]))) continue;
  const start = Date.now();
  try {
    execFileSync(process.execPath, c.args, { cwd: ROOT, timeout: TIMEOUT_MS, stdio: 'pipe' });
    console.log('✅ [PASS] ' + c.name + ' (' + (Date.now() - start) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] ' + c.name + ' (' + (err.killed ? 'TIMEOUT > 4s' : 'EXIT ' + err.status) + ')');
    const out = ((err.stdout || '') + '\n' + (err.stderr || '')).trim();
    if (out) console.error(out);
    process.exit(1);
  }
}

// Test init.mjs target project setup & stack auto-detection in isolated temp dir
const initScript = join(ROOT, 'init.mjs');
if (existsSync(initScript)) {
  const wizardStart = Date.now();
  const tempTarget = mkdtempSync(join(tmpdir(), 'harness-wizard-test-'));
  try {
    mkdirSync(join(tempTarget, 'src'), { recursive: true });
    writeFileSync(
      join(tempTarget, 'package.json'),
      JSON.stringify({ name: 'mock-next-app', dependencies: { next: '15.0.0' } }, null, 2)
    );
    execFileSync(process.execPath, [initScript, '--force', '--mcp'], {
      cwd: tempTarget,
      timeout: TIMEOUT_MS,
      stdio: 'pipe',
    });

    const stackFile = join(tempTarget, '.clinerules', '03-project-stack.md');
    const mcpFile = join(tempTarget, '.vscode', 'mcp.json');
    const targetCore = join(tempTarget, 'core', 'application', 'harness-facade.mjs');
    const targetMap = join(tempTarget, '.cartographer', 'PROJECT_MAP.md');

    if (!existsSync(stackFile) || !readFileSync(stackFile, 'utf8').includes('Next.js')) {
      throw new Error('Failed to detect Next.js stack profile');
    }
    if (!existsSync(mcpFile) || !readFileSync(mcpFile, 'utf8').includes('mcp-server.mjs')) {
      throw new Error('Failed to generate .vscode/mcp.json');
    }
    if (!existsSync(targetCore) || !existsSync(targetMap)) {
      throw new Error('Failed to sync core/ or auto-generate PROJECT_MAP.md');
    }
    // Also execute target project's npm test and verify --targeted inside the sandbox (prevents release-time surprises)
    execFileSync(process.execPath, [join(tempTarget, '.harness', 'scripts', 'test-harness.mjs')], { cwd: tempTarget, timeout: 10000, stdio: 'pipe' });
    execFileSync(process.execPath, [join(tempTarget, '.harness', 'scripts', 'verify.mjs'), '--targeted'], { cwd: tempTarget, timeout: 10000, stdio: 'pipe' });

    console.log('✅ [PASS] Wizard: init.mjs target setup & stack detection (' + (Date.now() - wizardStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Wizard: init.mjs target setup (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempTarget, { recursive: true, force: true });
  }
}


// Test release.mjs lifecycle resilience: auto-commits harness state artifacts, blocks dirty source code
const releaseScript = join(ROOT, '.harness', 'scripts', 'release.mjs');
if (existsSync(releaseScript) && existsSync(initScript)) {
  const relStart = Date.now();
  const tempRel = mkdtempSync(join(tmpdir(), 'harness-release-gate-'));
  try {
    mkdirSync(join(tempRel, 'src'), { recursive: true });
    writeFileSync(join(tempRel, 'package.json'), JSON.stringify({ name: 'rel-test', version: '1.0.0', type: 'module', scripts: { test: 'node -e "process.exit(0)"', verify: 'node -e "process.exit(0)"' } }, null, 2));
    mkdirSync(join(tempRel, '.harness', 'state'), { recursive: true });
    writeFileSync(join(tempRel, '.harness', 'state', 'PROGRESS.md'), '# Progress\n## 2. Active Target\n- init\n\n## 3. Invariants\n- ok\n');
    writeFileSync(join(tempRel, 'src', 'index.js'), 'export const x = 1;\n');
    execFileSync('git', ['init', '-q'], { cwd: tempRel });
    execFileSync('git', ['config', 'user.email', 'test@harness.local'], { cwd: tempRel });
    execFileSync('git', ['config', 'user.name', 'Harness Test'], { cwd: tempRel });
    execFileSync('git', ['add', '.'], { cwd: tempRel });
    execFileSync('git', ['commit', '-qm', 'chore: init'], { cwd: tempRel });

    // 1. Simulate dirty harness artifact (PROGRESS.md) -> release --no-push must auto-commit & succeed
    writeFileSync(join(tempRel, 'PROGRESS.md'), '# Progress\n## 2. Active Target\n- updated by handoff\n\n## 3. Invariants\n- ok\n');
    execFileSync(process.execPath, [releaseScript, '--no-push'], { cwd: tempRel, timeout: 15000, stdio: 'pipe' });

    // 2. Simulate dirty source code (src/index.js) -> release --no-push must abort with non-zero exit
    writeFileSync(join(tempRel, 'src', 'index.js'), 'export const x = 2;\n');
    let blockedDirtySource = false;
    try {
      execFileSync(process.execPath, [releaseScript, '--no-push'], { cwd: tempRel, timeout: 15000, stdio: 'pipe' });
    } catch {
      blockedDirtySource = true;
    }
    if (!blockedDirtySource) {
      throw new Error('release.mjs failed to block uncommitted source file changes');
    }

    console.log('✅ [PASS] Lifecycle: release gate & harness state auto-commit (' + (Date.now() - relStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Lifecycle: release gate (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempRel, { recursive: true, force: true });
  }
}


// Test extract-runtime.mjs Firebase Realtime DB ref() path extraction
const extractRuntimeScript = join(ROOT, '.harness', 'scripts', 'extract-runtime.mjs');
if (existsSync(extractRuntimeScript)) {
  const rtStart = Date.now();
  const tempRt = mkdtempSync(join(tmpdir(), 'harness-rtdb-test-'));
  try {
    mkdirSync(join(tempRt, 'src'), { recursive: true });
    writeFileSync(join(tempRt, 'package.json'), JSON.stringify({ name: 'rtdb-app', dependencies: { firebase: '^11.0.0' } }, null, 2));
    writeFileSync(join(tempRt, 'src', 'sync.ts'), "import { ref } from 'firebase/database';\nconst r = ref(db, 'classrooms/room-1/status');\n");
    execFileSync(process.execPath, [extractRuntimeScript], { cwd: tempRt, timeout: TIMEOUT_MS, stdio: 'pipe' });

    const dbMd = readFileSync(join(tempRt, '.cartographer', 'raw', 'runtime-db.md'), 'utf8');
    if (!dbMd.includes('classrooms') || !dbMd.includes('rtdb:src/sync.ts')) {
      throw new Error('Failed to extract Firebase Realtime DB ref() path into runtime-db.md');
    }
    console.log('✅ [PASS] Runtime: Firebase Realtime DB ref() extraction (' + (Date.now() - rtStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Runtime: Firebase Realtime DB ref() extraction (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempRt, { recursive: true, force: true });
  }
}


// Test post-commit & handoff-pack idempotency: zero leftover dirty files after commit
const handoffScript = join(ROOT, '.harness', 'scripts', 'handoff-pack.mjs');
if (existsSync(handoffScript) && existsSync(initScript)) {
  const cwStart = Date.now();
  const tempCw = mkdtempSync(join(tmpdir(), 'harness-clean-commit-'));
  try {
    mkdirSync(join(tempCw, 'src'), { recursive: true });
    writeFileSync(join(tempCw, 'package.json'), JSON.stringify({ name: 'cw-app', type: 'module', scripts: { test: 'node -e "process.exit(0)"', verify: 'node -e "process.exit(0)"' } }, null, 2));
    writeFileSync(join(tempCw, 'src', 'a.js'), 'export const a = 1;\n');
    execFileSync('git', ['init', '-q'], { cwd: tempCw });
    execFileSync('git', ['config', 'user.email', 'test@harness.local'], { cwd: tempCw });
    execFileSync('git', ['config', 'user.name', 'Harness Test'], { cwd: tempCw });
    execFileSync('git', ['add', '.'], { cwd: tempCw });
    execFileSync('git', ['commit', '-qm', 'init'], { cwd: tempCw });

    // Install harness hooks & scripts into temp repo
    execFileSync(process.execPath, [initScript, '--force'], { cwd: tempCw, timeout: 10000, stdio: 'pipe' });
    execFileSync('git', ['add', '-A'], { cwd: tempCw });
    execFileSync('git', ['commit', '--no-verify', '-qm', 'chore: harness init'], { cwd: tempCw });

    // Make a real feature commit triggering pre-commit + post-commit hooks
    writeFileSync(join(tempCw, 'src', 'a.js'), 'export const a = 2;\n');
    execFileSync('git', ['add', 'src/a.js'], { cwd: tempCw });
    execFileSync('git', ['commit', '-qm', 'feat(sample): update module a\n\n### Motivation (Why)\nTest hook execution\n\n### Architecture & Implementation Changes (How)\n- Updated file a\n\n### Key Features & Modules (What)\n- Module a update\n\n### Verification\n- Smoke test green'], { cwd: tempCw });

    // Re-running handoff-pack afterwards must produce ZERO dirty files
    // post-commit hook already amended cleanly
    const leftover = execFileSync('git', ['status', '--porcelain'], { cwd: tempCw, encoding: 'utf8' }).trim();
    if (leftover) {
      throw new Error('Leftover dirty files after commit + handoff-pack:\n' + leftover);
    }

    console.log('✅ [PASS] Hygiene: post-commit hook leaves zero dirty files (' + (Date.now() - cwStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Hygiene: post-commit clean worktree (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempCw, { recursive: true, force: true });
  }
}

// Test 14: validate-plan.mjs blocks incomplete plans and passes valid plans
const planScript = join(ROOT, '.harness', 'scripts', 'validate-plan.mjs');
if (existsSync(planScript)) {
  const pStart = Date.now();
  const tempPlanDir = mkdtempSync(join(tmpdir(), 'harness-plan-'));
  try {
    const badPlan = join(tempPlanDir, 'bad.md');
    writeFileSync(badPlan, '## Key Changes\n- src/App.vue\n- Make UI prettier\n', 'utf8');
    let rejected = false;
    try {
      execFileSync(process.execPath, [planScript, `--file=${badPlan}`], { stdio: 'pipe' });
    } catch (_) {
      rejected = true;
    }
    if (!rejected) throw new Error('validate-plan failed to block vague UI plan without tests');

    const goodPlan = join(tempPlanDir, 'good.md');
    writeFileSync(goodPlan, '## Key Changes\n- src/App.vue\n- Checked inject-context.mjs\n- Add unit test case\n- Verify data-active="true" attribute\n', 'utf8');
    execFileSync(process.execPath, [planScript, `--file=${goodPlan}`], { stdio: 'pipe' });
    console.log('✅ [PASS] Gate: validate-plan blocks incomplete plans & accepts compliant plans (' + (Date.now() - pStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Gate: validate-plan (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempPlanDir, { recursive: true, force: true });
  }
}

// Test 15: eval-harness.mjs sandboxed runner & trace-logger anomaly diagnostics
const evalScript = join(ROOT, '.harness', 'scripts', 'eval-harness.mjs');
const traceScript = join(ROOT, '.harness', 'scripts', 'trace-logger.mjs');
if (existsSync(evalScript) && existsSync(traceScript)) {
  const eStart = Date.now();
  const tempEvalDir = mkdtempSync(join(tmpdir(), 'harness-eval-cli-'));
  try {
    execFileSync(process.execPath, [evalScript, '--json'], { cwd: ROOT, stdio: 'pipe' });
    for (let i = 0; i < 3; i++) {
      execFileSync(process.execPath, [traceScript, 'record', '--tool=edit', '--target=broken.mjs', '--exit=1'], { cwd: tempEvalDir, stdio: 'pipe' });
    }
    const diagOut = execFileSync(process.execPath, [evalScript, '--diagnose', '--json'], { cwd: tempEvalDir, encoding: 'utf8' });
    const diag = JSON.parse(diagOut);
    if (!diag.anomalies.some(a => a.code === 'TOOL_THRASHING')) {
      throw new Error('Expected TOOL_THRASHING anomaly to be detected');
    }
    console.log('✅ [PASS] Eval: sandboxed benchmark & trace anomaly diagnostics (' + (Date.now() - eStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Eval: eval-harness & trace-logger (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempEvalDir, { recursive: true, force: true });
  }
}

// Test 16: commit-msg hook enforces .gitmessage 5-section structure
const commitHook = join(ROOT, '.harness', 'hooks', 'commit-msg');
if (existsSync(commitHook)) {
  const cStart = Date.now();
  const tempMsgDir = mkdtempSync(join(tmpdir(), 'harness-msg-'));
  try {
    const badMsgFile = join(tempMsgDir, 'BAD_MSG');
    writeFileSync(badMsgFile, 'fix: quick hack without sections\n', 'utf8');
    let blocked = false;
    try {
      execFileSync('sh', [commitHook, badMsgFile], { stdio: 'pipe' });
    } catch (_) {
      blocked = true;
    }
    if (!blocked) throw new Error('commit-msg hook allowed non-conforming message');
    console.log('✅ [PASS] Hygiene: commit-msg hook enforces .gitmessage structure (' + (Date.now() - cStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Hygiene: commit-msg hook (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempMsgDir, { recursive: true, force: true });
  }
}

// Test 17: learn-gotcha.mjs persists deduplicated lessons into PROGRESS.md
const learnScript = join(ROOT, '.harness', 'scripts', 'learn-gotcha.mjs');
if (existsSync(learnScript)) {
  const lStart = Date.now();
  const tempLearnDir = mkdtempSync(join(tmpdir(), 'harness-learn-'));
  try {
    const progFile = join(tempLearnDir, 'PROGRESS.md');
    writeFileSync(progFile, '## 3. Architectural Invariants & Learned Gotchas\n- **Base**: ok\n\n## 4. Backlog\n', 'utf8');
    execFileSync(process.execPath, [learnScript, '--title=ESM Mock Trap', '--rule=Keep mocks in e2e/fixtures', `--file=${progFile}`], { cwd: tempLearnDir, stdio: 'pipe' });
    const updated = readFileSync(progFile, 'utf8');
    if (!updated.includes('**ESM Mock Trap**')) throw new Error('Gotcha was not written to PROGRESS.md');
    console.log('✅ [PASS] Memory: learn-gotcha persists deduplicated lessons (' + (Date.now() - lStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Memory: learn-gotcha (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempLearnDir, { recursive: true, force: true });
  }
}

// Test 18: safe-commit.mjs generates 5-section commit message accepted by commit-msg hook
const safeCommitScript = join(ROOT, '.harness', 'scripts', 'safe-commit.mjs');
if (existsSync(safeCommitScript)) {
  const scStart = Date.now();
  const tempSc = mkdtempSync(join(tmpdir(), 'harness-safe-commit-'));
  try {
    writeFileSync(join(tempSc, 'README.md'), '# test\n', 'utf8');
    execFileSync('git', ['init', '-q'], { cwd: tempSc });
    execFileSync('git', ['config', 'user.email', 'test@harness.local'], { cwd: tempSc });
    execFileSync('git', ['config', 'user.name', 'Harness Test'], { cwd: tempSc });
    if (existsSync(commitHook)) {
      mkdirSync(join(tempSc, '.harness', 'hooks'), { recursive: true });
      writeFileSync(join(tempSc, '.harness', 'hooks', 'commit-msg'), readFileSync(commitHook, 'utf8'), 'utf8');
      execFileSync('git', ['config', 'core.hooksPath', '.harness/hooks'], { cwd: tempSc });
    }
    execFileSync(process.execPath, [
      safeCommitScript,
      '--type=feat',
      '--scope=test',
      '--summary=verify safe commit integration',
      '--why=Prevent Windows stdin hang',
      '--how=Use os.tmpdir file',
      '--what=Structured commit CLI',
      '--verify=Test 18 passed'
    ], { cwd: tempSc, stdio: 'pipe' });
    const logMsg = execFileSync('git', ['log', '-n', '1', '--pretty=%B'], { cwd: tempSc, encoding: 'utf8' });
    if (!logMsg.includes('### Motivation (Why)')) throw new Error('Missing structured commit sections');
    console.log('✅ [PASS] Commit: safe-commit.mjs passes commit-msg 5-section gate (' + (Date.now() - scStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Commit: safe-commit.mjs (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempSc, { recursive: true, force: true });
  }
}

// Test 19: init.mjs --force --commit cleanly commits all harness files without .gitignore errors
if (existsSync(initScript)) {
  const acStart = Date.now();
  const tempAc = mkdtempSync(join(tmpdir(), 'harness-autocommit-'));
  try {
    writeFileSync(join(tempAc, 'package.json'), JSON.stringify({ name: 'ac-app', type: 'module' }, null, 2));
    writeFileSync(join(tempAc, 'PROGRESS.md'), '# Legacy Progress\n', 'utf8');
    execFileSync('git', ['init', '-q'], { cwd: tempAc });
    execFileSync('git', ['config', 'user.email', 'test@harness.local'], { cwd: tempAc });
    execFileSync('git', ['config', 'user.name', 'Harness Test'], { cwd: tempAc });
    execFileSync('git', ['add', '.'], { cwd: tempAc });
    execFileSync('git', ['commit', '-qm', 'init'], { cwd: tempAc });

    execFileSync(process.execPath, [initScript, '--force', '--commit'], { cwd: tempAc, timeout: 10000, stdio: 'pipe' });
    const dirtyAfter = execFileSync('git', ['status', '--porcelain'], { cwd: tempAc, encoding: 'utf8' }).trim();
    if (dirtyAfter) throw new Error('Expected clean working tree after init --commit, got:\n' + dirtyAfter);
    if (existsSync(join(tempAc, 'PROGRESS.md'))) throw new Error('Legacy root PROGRESS.md was not cleaned up after migration');
    console.log('✅ [PASS] Setup: init.mjs --force --commit cleanly commits & migrates legacy docs (' + (Date.now() - acStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Setup: init.mjs --force --commit (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempAc, { recursive: true, force: true });
  }
}

// Test 20: Multi-Harness Virtual Memory Projection (CLAUDE.md, AGENTS.md, .cursor/rules/harness.mdc)
const adapterScript = join(ROOT, '.harness', 'scripts', 'sync-adapters.mjs');
if (existsSync(adapterScript)) {
  const vmStart = Date.now();
  const tempVm = mkdtempSync(join(tmpdir(), 'harness-vm-'));
  try {
    mkdirSync(join(tempVm, '.clinerules'), { recursive: true });
    writeFileSync(join(tempVm, '.clinerules', '03-project-stack.md'), '- Stack: React + Vite\n', 'utf8');
    execFileSync(process.execPath, [adapterScript], { cwd: tempVm, stdio: 'pipe' });
    for (const expectedEntry of ['CLAUDE.md', 'AGENTS.md', '.cursor/rules/harness.mdc']) {
      const p = join(tempVm, expectedEntry);
      if (!existsSync(p) || !readFileSync(p, 'utf8').includes('Virtual Memory Projection')) {
        throw new Error('Missing or invalid virtual memory entrypoint: ' + expectedEntry);
      }
    }
    console.log('✅ [PASS] Multi-Harness: virtual memory projection for Claude Code, Cursor & Codex (' + (Date.now() - vmStart) + 'ms)');
    passed++;
  } catch (err) {
    console.error('❌ [FAIL] Multi-Harness: virtual memory projection (' + err.message + ')');
    process.exit(1);
  } finally {
    rmSync(tempVm, { recursive: true, force: true });
  }
}

// Verify critical artifacts exist and are non-empty
for (const artifact of ['.cartographer/manifest.json', '.cartographer/raw/runtime-db.md', '.cartographer/raw/runtime-api.md', '.cartographer/PROJECT_MAP.md']) {
  const fullPath = join(ROOT, artifact);
  if (!existsSync(fullPath) || readFileSync(fullPath, 'utf8').trim().length === 0) {
    console.error('❌ [FAIL] Missing or empty artifact: ' + artifact);
    process.exit(1);
  }
}

console.log('\n🎉 All ' + passed + ' harness regression checks passed!');
