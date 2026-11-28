import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { captureIntervention } from '../../.harness/scripts/disengagement-trap.mjs';

test('captureIntervention records counterfactual capsule when human overrides AI WIP', () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-trap-'));
  try {
    execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo });
    execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: tmpRepo });

    const targetFile = path.join(tmpRepo, 'app.js');
    fs.writeFileSync(targetFile, 'const x = 1;\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: tmpRepo });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

    // 1. Simulate AI attempt + WIP snapshot
    fs.writeFileSync(targetFile, 'const x = 999; // AI attempt\n', 'utf8');
    const wipSha = execFileSync('git', ['stash', 'create'], { cwd: tmpRepo, encoding: 'utf8' }).trim();
    const logDir = path.join(tmpRepo, '.cartographer', 'backups');
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, 'wip-snapshots.log'), `${new Date().toISOString()} | ai | ${wipSha}\n`, 'utf8');

    // 2. Simulate Human override + commit
    fs.writeFileSync(targetFile, 'const x = 42; // Human golden fix\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: tmpRepo });
    execFileSync('git', ['commit', '-m', 'fix: human override'], { cwd: tmpRepo, stdio: 'ignore' });

    const capsule = captureIntervention(tmpRepo, { type: 'fix' });
    assert.ok(capsule, 'Expected counterfactual capsule to be created');
    assert.deepEqual(capsule.targetFiles, ['app.js']);
    assert.match(capsule.aiAttemptDiff, /999/);
    assert.match(capsule.humanGoldenDiff, /42/);
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
