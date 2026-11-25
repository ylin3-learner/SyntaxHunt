/**
 * Pure Implementation Plan Validator (Zero-Dependency)
 * @module core/services/plan-validator
 */
import { createPlanAuditReport } from '#core/domain/models.mjs';

export function validateImplementationPlan(markdownContent = '') {
  const text = String(markdownContent || '');
  const missingSections = [];
  const warnings = [];

  // 1. Target files check
  const hasFiles = /(?:Key Changes|Target Files|修改檔案|影響檔案)/i.test(text) &&
    /[a-zA-Z0-9_/-]+\.(?:mjs|js|ts|tsx|vue|jsx|json|md)/.test(text);
  if (!hasFiles) {
    missingSections.push('Target Files: Must list concrete file paths to be modified.');
  }

  // 2. Blast radius / impact check
  const hasImpact = /(?:inspect_impact|inject-context|blast radius|爆炸半徑|影響範圍)/i.test(text);
  if (!hasImpact) {
    missingSections.push('Impact Analysis: Must reference inspect_impact or inject-context check.');
  }

  // 3. New test coverage check when adding logic/state/events
  const addsBehavior = /(?:new state|add state|@\w+|emit|function|service|新增|擴充)/i.test(text);
  const mentionsNewTests = /(?:new test|unit test|add test|test case|新增測試|單元測試|測試案例)/i.test(text);
  if (addsBehavior && !mentionsNewTests) {
    missingSections.push('New Test Coverage: Must specify new unit/regression tests for added behavior.');
  }

  // 4. Deterministic UI acceptance check for frontend components
  const touchesUi = /\.(?:vue|tsx|jsx)\b/i.test(text);
  if (touchesUi) {
    const hasDeterministicUi = /(?:data-[a-z0-9-]+|aria-[a-z0-9-]+|class|DOM|selector|playwright|斷言|屬性)/i.test(text);
    if (!hasDeterministicUi) {
      missingSections.push('Deterministic UI Criteria: UI changes must specify verifiable DOM attributes or selectors.');
    }
  }

  if (/console\.log\(/i.test(text)) {
    warnings.push('Avoid raw console.log in production code; ensure hygiene gates pass.');
  }

  const valid = missingSections.length === 0;
  const summary = valid
    ? 'Implementation plan passed all deterministic gates.'
    : `Plan rejected: ${missingSections.length} missing requirement(s).`;

  return createPlanAuditReport({ valid, missingSections, warnings, summary });
}
