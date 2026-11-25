#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = process.cwd();
const TIMEOUT_MS = 4000;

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
    const targetMap = join(tempTarget, 'PROJECT_MAP.md');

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
    writeFileSync(join(tempRel, 'PROGRESS.md'), '# Progress\n## 2. Active Target\n- init\n\n## 3. Invariants\n- ok\n');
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
    execFileSync('git', ['commit', '-qm', 'feat: update a'], { cwd: tempCw });

    // Re-running handoff-pack afterwards must produce ZERO dirty files
    execFileSync(process.execPath, [handoffScript, '--git-only'], { cwd: tempCw, timeout: 5000, stdio: 'pipe' });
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

// Verify critical artifacts exist and are non-empty
for (const artifact of ['.cartographer/manifest.json', '.cartographer/raw/runtime-db.md', '.cartographer/raw/runtime-api.md', 'PROJECT_MAP.md']) {
  const fullPath = join(ROOT, artifact);
  if (!existsSync(fullPath) || readFileSync(fullPath, 'utf8').trim().length === 0) {
    console.error('❌ [FAIL] Missing or empty artifact: ' + artifact);
    process.exit(1);
  }
}

console.log('\n🎉 All ' + passed + ' harness regression checks passed!');
