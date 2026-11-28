import test from 'node:test';
import assert from 'node:assert/strict';
import { auditScriptTimeoutSafety, evaluateExecutionBudget } from '#core/domain/timeout-guard.mjs';

test('auditScriptTimeoutSafety detects unguarded execFileSync calls', () => {
  const riskyCode = `import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['status'], { cwd: '.' });\n`;
  const safeCode = `import { execFileSync } from 'node:child_process';\nexecFileSync('git', ['status'], { cwd: '.', timeout: 5000 });\n`;

  assert.equal(auditScriptTimeoutSafety('risky.mjs', riskyCode).timeoutSafe, false);
  assert.equal(auditScriptTimeoutSafety('safe.mjs', safeCode).timeoutSafe, true);
});

test('evaluateExecutionBudget flags commands exceeding 50% of 30s LLM tool limit', () => {
  assert.equal(evaluateExecutionBudget('fast', 2500).status, 'OPTIMAL');
  assert.equal(evaluateExecutionBudget('slow', 18000).status, 'BUDGET_WARNING');
  assert.equal(evaluateExecutionBudget('hung', 31000).status, 'TIMEOUT_BREACH');
});
