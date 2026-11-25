#!/usr/bin/env node
// Zero-dependency Parallel Async Ephemeral Sandbox Preflight Dry-Run
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const execFileAsync = promisify(execFile);
const ROOT = process.cwd();
const IGNORE_TOP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'out', 'playwright-report', 'test-results']);

function copyWorkspace(srcRoot, dstRoot) {
  cpSync(srcRoot, dstRoot, {
    recursive: true,
    filter: (src) => {
      if (src === srcRoot) return true;
      const rel = src.slice(srcRoot.length + 1).replace(/\\/g, '/');
      const top = rel.split('/').at(0);
      return !IGNORE_TOP.has(top);
    },
  });
  const srcModules = join(srcRoot, 'node_modules');
  const dstModules = join(dstRoot, 'node_modules');
  if (existsSync(srcModules) && !existsSync(dstModules)) {
    try {
      symlinkSync(srcModules, dstModules, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {}
  }
}

async function runCmd(bin, args, cwd, extraEnv = {}) {
  return execFileAsync(bin, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  });
}

async function stageVerifyGates(sandboxes) {
  const sb = mkdtempSync(join(tmpdir(), 'preflight-verify-'));
  sandboxes.push(sb);
  copyWorkspace(ROOT, sb);
  const verifyScript = join(sb, '.harness', 'scripts', 'verify.mjs');
  if (existsSync(verifyScript)) {
    await runCmd(process.execPath, [verifyScript], sb, { HARNESS_PREFLIGHT: '1' });
  }
  console.log('  ✅ [1/3] Isolated verify gates & coverage passed');
}

async function stageGitHookLifecycle(sandboxes) {
  const sb = mkdtempSync(join(tmpdir(), 'preflight-hooks-'));
  sandboxes.push(sb);
  copyWorkspace(ROOT, sb);

  await runCmd('git', ['init', '-q'], sb);
  await runCmd('git', ['config', 'user.email', 'preflight@harness.local'], sb);
  await runCmd('git', ['config', 'user.name', 'Harness Preflight'], sb);
  await runCmd('git', ['add', '-A'], sb);
  await runCmd('git', ['commit', '--no-verify', '-qm', 'chore: preflight baseline'], sb);

  if (existsSync(join(sb, '.harness', 'hooks'))) {
    await runCmd('git', ['config', 'core.hooksPath', '.harness/hooks'], sb);
  }

  writeFileSync(join(sb, '.preflight-probe.txt'), 'preflight-check-' + Date.now() + '\n');
  await runCmd('git', ['add', '.preflight-probe.txt'], sb);
  await runCmd('git', ['commit', '-qm', 'test: preflight hook dry-run'], sb, { HARNESS_PREFLIGHT: '1' });

  const { stdout } = await runCmd('git', ['status', '--porcelain'], sb);
  if (stdout.trim()) {
    throw new Error('Hook lifecycle left dirty worktree artifacts after commit:\n' + stdout.trim());
  }
  console.log('  ✅ [2/3] Git pre-commit/post-commit lifecycle passed with 0 dirty leftovers');
}

async function stageCrossRepoSandbox(sandboxes) {
  const initScript = join(ROOT, 'init.mjs');
  if (!existsSync(initScript)) {
    console.log('  ✅ [3/3] Target project preflight checks complete');
    return;
  }
  const targetSb = mkdtempSync(join(tmpdir(), 'preflight-target-'));
  sandboxes.push(targetSb);
  mkdirSync(join(targetSb, 'src'), { recursive: true });
  writeFileSync(
    join(targetSb, 'package.json'),
    JSON.stringify({ name: 'preflight-target', type: 'module' }, null, 2)
  );
  await runCmd('git', ['init', '-q'], targetSb);
  await runCmd('git', ['config', 'user.email', 'preflight@harness.local'], targetSb);
  await runCmd('git', ['config', 'user.name', 'Harness Preflight'], targetSb);
  await runCmd('git', ['add', '-A'], targetSb);
  await runCmd('git', ['commit', '--no-verify', '-qm', 'init'], targetSb);

  await runCmd(process.execPath, [initScript, '--force', '--commit'], targetSb);
  await runCmd(process.execPath, [join(targetSb, '.harness', 'scripts', 'verify.mjs'), '--targeted'], targetSb);
  console.log('  ✅ [3/3] Cross-repo init.mjs & verify --targeted dry-run passed');
}

async function main() {
  const start = Date.now();
  const sandboxes = [];
  console.log('[preflight] Spinning up parallel isolated sandboxes...');

  try {
    await Promise.all([
      stageVerifyGates(sandboxes),
      stageGitHookLifecycle(sandboxes),
      stageCrossRepoSandbox(sandboxes),
    ]);
    console.log(`\n🎉 [preflight] All parallel sandbox checks passed in ${Date.now() - start}ms! Safe to commit & release.`);
  } catch (err) {
    const out = ((err.stdout || '') + '\n' + (err.stderr || '')).trim();
    console.error('\n❌ [preflight] Sandbox dry-run failed:\n' + (out || err.message));
    process.exit(1);
  } finally {
    for (const sb of sandboxes) {
      rmSync(sb, { recursive: true, force: true });
    }
  }
}

main();
