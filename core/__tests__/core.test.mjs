import test from 'node:test';
import assert from 'node:assert';
import { assertEcosystemIntegrity } from '#core/domain/kernel-health.mjs';

test('🧠 [Meta-Harness Core Invariant] Verification of Micro-kernel Bus Alignment', () => {
  const report = assertEcosystemIntegrity();
  assert.strictEqual(report.ok, true, 'Micro-kernel bus controller and 4 defense plugins must be aligned.');
  assert.strictEqual(report.verifiedCount, 5, 'Ecosystem health verification count mismatch.');
});
