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

/** pure function: auditActivePlan *******************************************/
export function auditActivePlan(planObj, { actualMetrics } = {}) {
  const errors = [];

  // --- Field 1: targetFiles (array, must contain real paths) ---
  if (!Array.isArray(planObj.targetFiles)) {
    errors.push('targetFiles: must be an array.');
  } else {
    for (const f of planObj.targetFiles) {
      if (typeof f !== 'string' || f.trim() === '') {
        errors.push('targetFiles: each entry must be a non-empty string.');
        break;
      }
      if (!/^[/#core/.+\.(mjs|js|ts|md)$/.test(f) && !/^[a-zA-Z0-9_/-]+\.(mjs|js|ts|md)$/.test(f)) {
        errors.push(`targetFiles: '${f}' appears hallucinated - must match REPO_MAP or real file pattern.`);
        break;
      }
    }
  }

  // --- Field 2: evidenceSnippet (string, no speculative words) ---
  const speculatoryWords = /(?:typically|probably|assumed|roughly|approximately)/i;
  if (!planObj.evidenceSnippet || typeof planObj.evidenceSnippet !== 'string') {
    errors.push('evidenceSnippet: must be a non-empty string.');
  } else if (speculatoryWords.test(planObj.evidenceSnippet)) {
    errors.push('evidenceSnippet: must not contain speculative words like "typically", "probably", or "assumed".');
  } else if (planObj.evidenceSnippet.length < 10) {
    errors.push('evidenceSnippet: must contain substantive evidence (minimum 10 characters).');
  }

  // --- Field 3: simplicityCheck (object: { newFilesCount, mergeJustification }) ---
  if (!planObj.simplicityCheck || typeof planObj.simplicityCheck !== 'object') {
    errors.push('simplicityCheck: must be an object { newFilesCount, mergeJustification }.');
  } else {
    const sc = planObj.simplicityCheck;
    if (typeof sc.newFilesCount !== 'number') {
      errors.push('simplicityCheck.newFilesCount: must be a number.');
    } else if (sc.newFilesCount > 0 && (!sc.mergeJustification || typeof sc.mergeJustification !== 'string' || sc.mergeJustification.trim() === '')) {
      errors.push('simplicityCheck: newFilesCount > 0 requires a non-empty mergeJustification string.');
    }
    if (typeof sc.mergeJustification !== 'string') {
      errors.push('simplicityCheck.mergeJustification: must be a string.');
    }
  }

  // --- Field 4: invariantCheck (object: { coldStartHandled, noMetricGaming }) ---
  if (!planObj.invariantCheck || typeof planObj.invariantCheck !== 'object') {
    errors.push('invariantCheck: must be an object { coldStartHandled, noMetricGaming }.');
  } else {
    const ic = planObj.invariantCheck;
    if (typeof ic.coldStartHandled !== 'string' || ic.coldStartHandled.trim() === '') {
      errors.push('invariantCheck.coldStartHandled: must be a non-empty string.');
    }
    if (typeof ic.noMetricGaming !== 'string' || ic.noMetricGaming.trim() === '') {
      errors.push('invariantCheck.noMetricGaming: must be a non-empty string.');
    }
  }

  const valid = errors.length === 0;
  return { valid, errors, summary: valid ? 'Active plan passed all PoT invariant checks.' : `Plan rejected: ${errors.length} invariant violation(s).` };
}

/** CLI entrypoint: audit the active plan and write token *********************/
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const fileArg = args.find(a => a.startsWith('--file='));
  const planPath = fileArg ? fileArg.replace('--file=', '') : '.harness/state/ACTIVE_PLAN.json';

  try {
    const fs = await import('node:fs');
    const planContent = fs.readFileSync(planPath, 'utf-8');
    const planObj = JSON.parse(planContent);

    const result = auditActivePlan(planObj, { actualMetrics: undefined });

    if (result.valid) {
      const crypto = await import('node:crypto');
      const token = crypto.createHash('sha256').update(JSON.stringify(planObj)).digest('hex');
      // Ensure .harness/state directory exists
      const path = await import('node:path');
      const stateDir = path.dirname(planPath);
      const ensured = fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync('.harness/state/.plan-token', token);
      console.log(`\u2705 ACTIVE_PLAN.json audited and PASSED. Token written to .harness/state/.plan-token`);
      process.exit(0);
    } else {
      console.error('\u274c ACTIVE_PLAN.json audit FAILED:');
      result.errors.forEach(e => console.error(`  - ${e}`));
      process.exit(1);
    }
  } catch (err) {
    console.error(`\u274c Failed to audit ACTIVE_PLAN.json: ${err.message}`);
    process.exit(1);
  }
}
