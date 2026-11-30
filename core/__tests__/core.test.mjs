import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditPlanContent,
  shouldTriggerMvcAudit,
  classifyIncrementalImpact
} from '../domain/pure-functions.mjs';
import {
  adaptContextPure,
  cryptographicBindPure,
  verifyDocGovernancePure,
  computeDocDrift
} from '../domain/doc-governance.mjs';

test('auditPlanContent: passes clean plan and catches Rule A, B, C, D, E & Project rules', () => {
  const clean = auditPlanContent('## Plan\nUpdate pure logic safely.');
  assert.equal(clean.ok, true);
  assert.equal(clean.score, 100);

  const badIo = auditPlanContent('## core/domain/x.mjs\nimport fs from "node:fs";');
  assert.equal(badIo.ok, false);
  assert.ok(badIo.violations.some((v) => v.includes('Rule A')));

  const badSyntax = auditPlanContent('```js\nconst a = (;\n```');
  assert.equal(badSyntax.ok, false);
  assert.ok(badSyntax.violations.some((v) => v.includes('Rule B')));

  const badTest = auditPlanContent('Create core/__tests__/extra.test.mjs');
  assert.equal(badTest.ok, false);
  assert.ok(badTest.violations.some((v) => v.includes('Rule C')));

  const tooMany = auditPlanContent('Create a.py\nCreate b.py\nCreate c.py');
  assert.equal(tooMany.ok, false);
  assert.ok(tooMany.violations.some((v) => v.includes('Rule D')));

  const hardcodedCore = auditPlanContent('Implement project mode that scans core/ directory only');
  assert.equal(hardcodedCore.ok, false);
  assert.ok(hardcodedCore.violations.some((v) => v.includes('Rule E')));

  const projectViolation = auditPlanContent(
    'In src/domain/user.py use requests',
    {},
    { mode: 'project', forbiddenPatterns: [{ pathPrefix: 'src/domain/', disallow: ['requests'] }] }
  );
  assert.equal(projectViolation.ok, false);
});

test('shouldTriggerMvcAudit: triggers on multiples of 5 rules', () => {
  assert.equal(shouldTriggerMvcAudit({ rules: { a: 1, b: 2, c: 3, d: 4, e: 5 } }).mvcAuditRequired, true);
  assert.equal(shouldTriggerMvcAudit({ rules: { a: 1 } }).mvcAuditRequired, false);
});

test('classifyIncrementalImpact: DOC_ONLY, INCREMENTAL, and reverse dependency FULL upgrade', () => {
  assert.equal(classifyIncrementalImpact([]).tier, 'FULL');
  assert.equal(classifyIncrementalImpact(['README.md']).tier, 'DOC_ONLY');

  const edges = {
    'src/app.py': ['src/core_engine.py'],
    'src/worker.py': ['src/core_engine.py'],
    'src/core_engine.py': ['src/utils/helper.py'],
    'src/leaf.py': []
  };
  // src/core_engine.py has in-degree 2 -> inferred as core!
  // Modifying helper.py propagates backward to core_engine.py -> upgrades to FULL!
  const reachCore = classifyIncrementalImpact(['src/utils/helper.py'], edges);
  assert.equal(reachCore.tier, 'FULL');
  assert.ok(reachCore.impactedNodes.includes('src/core_engine.py'));

  const isolated = classifyIncrementalImpact(['src/leaf.py'], edges);
  assert.equal(isolated.tier, 'INCREMENTAL');
});

test('doc-governance: adaptContextPure, cryptographicBindPure, verifyDocGovernancePure, computeDocDrift', () => {
  const reality = {
    mode: 'project',
    timestamp: 1000,
    physical: { totalFiles: 45 },
    semantic: { rulesSchema: { ruleCount: 5 } },
    docBindingRefs: { 'README.md': 'h1' },
    codeSectionRefs: { 'src/a.py': 'README.md', 'src/b.py': null }
  };

  const ctx = adaptContextPure(reality, 250, 'agent');
  assert.equal(ctx.scale, 'small');
  assert.equal(ctx.coldStart.summary.alwaysShow, true);

  const bind = cryptographicBindPure(reality, { docContent: 'Hello   world' });
  assert.equal(bind.verifyBinding(bind.bindingHash), true);
  assert.equal(bind.verifyBinding('wrong'), false);

  const govBad = verifyDocGovernancePure({ rules: {} }, 40);
  assert.equal(govBad.valid, false);
  assert.equal(govBad.warnings.length, 1);

  const govOk = verifyDocGovernancePure(
    { rules: { 'rule-doc-binding': {}, 'rule-hci-pruning': {}, 'rule-doc-coldstart': {} } },
    100
  );
  assert.equal(govOk.valid, true);

  const drift = computeDocDrift(reality, { 'README.md': 'old', 'OLD.md': 'h2' });
  assert.equal(drift.modified.length, 1);
  assert.equal(drift.ghost.length, 1);
  assert.equal(drift.added.length, 1);
});

import { resolveDeploymentTrack } from '../domain/deployment-advisor.mjs';
import {
  calcWorkingSetEntropy,
  evaluateGenome,
  compareGenomes
} from '../domain/evolution-objective.mjs';
import { buildHumanDocBlueprint } from '../domain/human-doc-composer.mjs';
import {
  createModuleNode,
  createRuntimeContract,
  createRiskReport,
  createVerifyGate,
  createPlanAuditReport,
  createEvalTask,
  createTraceSpan,
  createEvalReport
} from '../domain/models.mjs';
import {
  calcDependencyReachability,
  calcJaccardSimilarity
} from '../domain/pure-functions.mjs';
import { planTopologicalMicroSprints } from '../domain/sprint-planner.mjs';
import {
  auditScriptTimeoutSafety,
  evaluateExecutionBudget
} from '../domain/timeout-guard.mjs';

test('deployment-advisor: covers local blackbox, air-gapped, and cloud tracks', () => {
  const dlp = resolveDeploymentTrack({ strictDlpMonitoring: true });
  assert.equal(dlp.track, 'TRACK_A_LOCAL_BLACKBOX');

  const airgap = resolveDeploymentTrack({ strictDlpMonitoring: false, allowExternalNetwork: false, allowUnsignedExe: true });
  assert.equal(airgap.track, 'TRACK_A_LOCAL_BLACKBOX');

  const cloud = resolveDeploymentTrack({
    strictDlpMonitoring: false,
    allowExternalNetwork: true,
    remoteEndpointUrl: 'https://example.com'
  });
  assert.equal(cloud.track, 'TRACK_B_CLOUD_ISOLATED');

  const fallback = resolveDeploymentTrack({
    strictDlpMonitoring: false,
    allowExternalNetwork: true,
    remoteEndpointUrl: ''
  });
  assert.equal(fallback.track, 'TRACK_A_LOCAL_BLACKBOX');
});

test('evolution-objective & human-doc-composer: entropy, genome comparison, and HCI blueprint', () => {
  const entropy = calcWorkingSetEntropy([{ id: 'r1', hitCount: 5, charLength: 200 }], 4096);
  assert.equal(typeof entropy, 'number');

  const score = evaluateGenome({ passRate: 1, avgTokens: 1000, latencyMs: 500 });
  assert.equal(typeof score, 'number');
  assert.ok(compareGenomes(0.95, 0.90));
  assert.ok(compareGenomes(0.80, 0.90));
  assert.ok(compareGenomes(0.902, 0.90));

  const bpZh = buildHumanDocBlueprint({
    projectName: 'Demo',
    intentCommands: [{ intent: 'Run', terminalCmd: 'npm test', outcome: 'Pass' }],
    deepInventoryRows: new Array(15).fill({ name: 'f.mjs' }),
    lang: 'zh-TW'
  });
  assert.ok(bpZh);

  const bpEn = buildHumanDocBlueprint({ lang: 'en-US' });
  assert.ok(bpEn);
});

test('models, sprint-planner, timeout-guard, and remaining pure-functions', () => {
  assert.ok(createModuleNode({ name: 'M1' }).name);
  assert.ok(createRuntimeContract({ name: 'C1' }));
  assert.ok(createRiskReport({ title: 'T1' }).title);
  assert.ok(createVerifyGate({}));
  assert.ok(createPlanAuditReport({ ok: true }));
  assert.ok(createEvalTask({}));
  assert.ok(createTraceSpan({ tool: 'verify' }));
  assert.ok(createEvalReport({ passed: 1, total: 1 }));

  assert.equal(calcJaccardSimilarity([], ['a']), 1.0);
  assert.equal(calcJaccardSimilarity(['a', 'b'], ['b', 'c']), 1 / 3);
  assert.ok(calcDependencyReachability('verify.mjs'));

  const sprints = planTopologicalMicroSprints(['a.mjs', 'b.mjs'], { 'b.mjs': ['a.mjs'] });
  assert.equal(sprints.totalSprints, 1);

  const safe = auditScriptTimeoutSafety('ok.mjs', 'execFileSync("git", [], { timeout: 5000 })');
  assert.equal(safe.timeoutSafe, true);
  const unsafe = auditScriptTimeoutSafety('bad.mjs', 'execFileSync("git", [])');
  assert.equal(unsafe.timeoutSafe, false);

  assert.equal(evaluateExecutionBudget('verify', 1000).status, 'OPTIMAL');
  assert.equal(evaluateExecutionBudget('verify', 40000).status, 'TIMEOUT_BREACH');
});
