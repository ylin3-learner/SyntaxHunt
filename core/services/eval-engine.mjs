/**
 * Pure Eval & Trace Anomaly Diagnostics Engine (Zero-Dependency)
 * @module core/services/eval-engine
 */
import { createEvalReport } from '#core/domain/models.mjs';

export function evaluateFinalState(task, actualState = {}) {
  const assertions = [];
  const existingFiles = new Set(actualState.files || []);
  const fileContents = actualState.fileContents || {};
  const passedGates = new Set(actualState.passedGates || []);

  for (const reqFile of task.expectedFiles || []) {
    const ok = existingFiles.has(reqFile);
    assertions.push({
      type: 'expected_file',
      target: reqFile,
      passed: ok,
      message: ok ? `Found expected file: ${reqFile}` : `Missing expected file: ${reqFile}`,
    });
  }

  for (const rule of task.forbiddenPatterns || []) {
    const regex = new RegExp(rule.pattern);
    let violatedFile = null;
    for (const [fPath, content] of Object.entries(fileContents)) {
      if (rule.scopePrefix && !fPath.startsWith(rule.scopePrefix)) continue;
      if (regex.test(String(content))) {
        violatedFile = fPath;
        break;
      }
    }
    assertions.push({
      type: 'forbidden_pattern',
      target: rule.pattern,
      passed: violatedFile === null,
      message: violatedFile === null
        ? `Clean of forbidden pattern: ${rule.pattern}`
        : `Forbidden pattern '${rule.pattern}' matched in ${violatedFile}`,
    });
  }

  for (const gate of task.requiredGates || []) {
    const ok = passedGates.has(gate);
    assertions.push({
      type: 'required_gate',
      target: gate,
      passed: ok,
      message: ok ? `Gate passed: ${gate}` : `Required gate not passed: ${gate}`,
    });
  }

  const total = assertions.length;
  const passedCount = assertions.filter(a => a.passed).length;
  const passRate = total === 0 ? 100 : Math.round((passedCount / total) * 100);
  const passed = total === passedCount;

  return createEvalReport({
    taskId: task.id,
    passed,
    passRate,
    stepCount: actualState.stepCount || 0,
    assertions,
    anomalies: actualState.anomalies || [],
  });
}

export function diagnoseTraceAnomalies(spans = [], { maxSteps = 15 } = {}) {
  const anomalies = [];
  if (!Array.isArray(spans) || spans.length === 0) return anomalies;

  // 1. TOOL_THRASHING: >= 3 consecutive failures on same tool+target
  let streak = 1;
  for (let i = 1; i < spans.length; i++) {
    const prev = spans[i - 1];
    const curr = spans[i];
    if (curr.exitCode !== 0 && prev.exitCode !== 0 && curr.tool === prev.tool && curr.target === prev.target) {
      streak++;
      if (streak === 3) {
        anomalies.push({
          code: 'TOOL_THRASHING',
          step: curr.step,
          detail: `Repeated failure (>=3x) on ${curr.tool} (${curr.target})`,
        });
      }
    } else {
      streak = 1;
    }
  }

  // 2. BLIND_SEARCH: > 3 search/read calls before any impact/context check
  let sawImpactCheck = false;
  let blindReads = 0;
  for (const s of spans) {
    if (/inspect_impact|inject-context/i.test(s.tool) || /inject-context/i.test(s.target)) {
      sawImpactCheck = true;
    } else if (!sawImpactCheck && /search|grep|read|find/i.test(s.tool)) {
      blindReads++;
      if (blindReads === 4) {
        anomalies.push({
          code: 'BLIND_SEARCH',
          step: s.step,
          detail: 'Performed >3 search/read operations without running inspect_impact or inject-context first.',
        });
      }
    }
  }

  // 3. GATE_BYPASS: handoff/complete action without prior passing verify
  let verifyPassed = false;
  for (const s of spans) {
    if ((/verify/i.test(s.tool) || /verify\.mjs/i.test(s.target)) && s.exitCode === 0) {
      verifyPassed = true;
    }
    if (/handoff|complete|finish/i.test(s.tool) && !verifyPassed) {
      anomalies.push({
        code: 'GATE_BYPASS',
        step: s.step,
        detail: 'Attempted handoff/completion without a passing verify gate in trace.',
      });
    }
  }

  // 4. STEP_BLOAT: total steps exceed maxSteps
  if (spans.length > maxSteps) {
    anomalies.push({
      code: 'STEP_BLOAT',
      step: spans.length,
      detail: `Trace length (${spans.length}) exceeded maxSteps threshold (${maxSteps}).`,
    });
  }

  return anomalies;
}
