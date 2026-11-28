import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShadowAblation } from '../../.harness/scripts/shadow-ablate.mjs';

test('runShadowAblation executes 4-arm ablation in isolated sandbox and outputs report', () => {
  const tmpSandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-ablate-unit-'));
  try {
    const report = runShadowAblation(tmpSandbox);
    assert.equal(typeof report.sandboxIsolated, 'boolean');
    assert.ok(report.arms.Full_Reflexive);
    assert.ok(report.arms.No_Jg_Guard);
    assert.ok(report.arms.No_Decay);
    assert.ok(report.arms.Static_Baseline);
    assert.equal(typeof report.summary.fullScore, 'number');
    assert.equal(fs.existsSync(path.join(tmpSandbox, '.harness', 'state', 'ABLATION_REPORT.json')), true);
  } finally {
    fs.rmSync(tmpSandbox, { recursive: true, force: true });
  }
});
