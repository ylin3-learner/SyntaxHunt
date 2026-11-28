// Pure Domain Timeout Budget & Subprocess Guard Auditor (Zero I/O)

/**
 * 靜態稽核腳本原始碼中的子進程呼叫是否具備顯式 timeout 防護，並評估超時風險
 */
export function auditScriptTimeoutSafety(filePath, sourceCode = '', { maxAgentToolBudgetMs = 15000 } = {}) {
  const findings = [];
  const syncCallRegex = /\b(execFileSync|execSync|spawnSync)\s*\(/g;
  let match;
  let totalSyncCalls = 0;
  let unguardedCalls = 0;

  while ((match = syncCallRegex.exec(sourceCode)) !== null) {
    totalSyncCalls++;
    const snippet = sourceCode.slice(match.index, match.index + 320);
    if (!/\btimeout\s*:/.test(snippet)) {
      unguardedCalls++;
      const lineNo = sourceCode.slice(0, match.index).split(/\r?\n/).length;
      findings.push({
        file: filePath,
        line: lineNo,
        api: match.at(1),
        severity: 'WARN',
        recommendation: `Add explicit timeout (<= ${maxAgentToolBudgetMs}ms) to ${match.at(1)}() options to prevent LLM tool hang.`,
      });
    }
  }

  return {
    file: filePath,
    totalSyncCalls,
    unguardedCalls,
    timeoutSafe: unguardedCalls === 0,
    maxAgentToolBudgetMs,
    findings,
  };
}

/**
 * 評估實測耗時是否超出 Agent 工具安全時間預算（30s 工具上限的 50% 安全線 = 15s）
 */
export function evaluateExecutionBudget(commandName, durationMs, { hardTimeoutMs = 30000 } = {}) {
  const safeBudgetMs = Math.floor(hardTimeoutMs * 0.5);
  const ratio = Number((durationMs / hardTimeoutMs).toFixed(3));
  let status = 'OPTIMAL';
  let action = 'NONE';

  if (durationMs >= hardTimeoutMs) {
    status = 'TIMEOUT_BREACH';
    action = 'Split into targeted gate (--targeted) + SHA-256 workspace fingerprint cache + worker concurrency.';
  } else if (durationMs > safeBudgetMs) {
    status = 'BUDGET_WARNING';
    action = 'Add SHA-256 fingerprint short-circuit or skip duplicate template mirror execution.';
  }

  return {
    command: commandName,
    durationMs,
    safeBudgetMs,
    hardTimeoutMs,
    utilizationRatio: ratio,
    status,
    action,
  };
}
