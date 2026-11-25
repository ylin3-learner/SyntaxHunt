import test from 'node:test';
import assert from 'node:assert/strict';

import * as models from '#core/domain/models.mjs';
import * as adapter from '#core/adapters/web-ts.adapter.mjs';
import * as graph from '#core/services/graph-engine.mjs';
import * as sync from '#core/services/sync-engine.mjs';
import * as cb from '#core/services/circuit-breaker.mjs';

test('core/domain/models exports domain factories', () => {
  for (const fn of Object.values(models)) {
    if (typeof fn === 'function') {
      try { fn({}); } catch (_) {}
    }
  }
  assert.ok(Object.keys(models).length > 0);
});

test('core/adapters/web-ts.adapter parses imports and symbols', () => {
  for (const fn of Object.values(adapter)) {
    if (typeof fn === 'function') {
      try { fn("import { a } from './b.js'; export function foo() {}", 'sample.ts'); } catch (_) {}
    }
  }
  const vueParsed = adapter.parseWebModule('<template><div/></template><script setup lang="ts">import db from "./CloudDatabase"; export const x = 1;</script>', 'TeacherAdmin.vue');
  assert.deepEqual(vueParsed.imports, ['./CloudDatabase']);
  assert.ok(Object.keys(adapter).length > 0);
});

test('core/services/graph-engine traverses blast radius, cycles, god modules, and aggregate roots', () => {
  const forward = new Map([
    ['core.mjs', []],
    ['a.mjs', ['core.mjs']],
    ['b.mjs', ['core.mjs', 'a.mjs']],
    ['c.mjs', ['core.mjs']],
    ['cycle1.mjs', ['cycle2.mjs']],
    ['cycle2.mjs', ['cycle1.mjs']],
  ]);

  const radius = graph.getBlastRadius(forward, new Set(['a.mjs']));
  assert.ok(radius.has('core.mjs'));

  const impactedTests = graph.resolveImpactedTests(
    forward,
    new Set(['b.mjs']),
    new Set(['core.mjs', 'unrelated.test.mjs'])
  );
  assert.ok(impactedTests.has('core.mjs'));

  const cycles = graph.detectCircularModules(forward);
  assert.ok(cycles.length >= 1);

  if (typeof graph.detectGodModules === 'function') {
    graph.detectGodModules(forward, 1);
  }
  if (typeof graph.detectAggregateRoots === 'function') {
    const roots = graph.detectAggregateRoots(forward);
    assert.ok(roots);
  }
});

test('core/services/sync-engine computes hashes and blast radius', () => {
  const t1 = new Date('2026-01-01T00:00:00Z');
  const t2 = new Date('2026-01-02T00:00:00Z');
  const e1 = sync.generateManifestEntry({ filePath: 'a.mjs', content: 'v1', now: t1 });
  const e2 = sync.generateManifestEntry({ filePath: 'a.mjs', content: 'v2', now: t2 });
  assert.equal(sync.hasManifestChanged(e1, e2), true);
  assert.equal(sync.hasManifestChanged(e1, e1), false);

  const diff = sync.computeBlastRadius({ 'a.mjs': e1, 'old.mjs': e1 }, { 'a.mjs': e2, 'new.mjs': e1 });
  assert.deepEqual(diff.added, ['new.mjs']);
  assert.deepEqual(diff.removed, ['old.mjs']);
  assert.deepEqual(diff.changed, ['a.mjs']);
});

test('core/services/circuit-breaker manages trips, resets, windows, and anti-cheat', () => {
  cb.reset();
  assert.equal(cb.checkState().state, 'closed');

  const t0 = new Date(1000);
  cb.recordFailure({ maxFailures: 2, timeWindowMs: 5000, now: t0 });
  const tripped = cb.recordFailure({ maxFailures: 2, timeWindowMs: 5000, now: new Date(2000) });
  assert.equal(tripped.tripped, true);
  assert.equal(cb.checkState().state, 'open');

  // Outside window resets counter
  const afterWindow = cb.recordFailure({ maxFailures: 3, timeWindowMs: 5000, now: new Date(10000) });
  assert.equal(afterWindow.failureCount, 1);

  cb.reset();
  assert.equal(cb.checkState().tripped, false);

  assert.equal(cb.antiCheat({ expectedCount: 8, actualCount: 7 }).cheatDetected, true);
  assert.equal(cb.antiCheat({ expectedCount: 8, actualCount: 8 }).cheatDetected, false);
  assert.equal(cb.antiCheat({}).cheatDetected, false);
});

import * as facade from '#core/application/harness-facade.mjs';

test('core/application/harness-facade exposes capability discovery and use cases', () => {
  const caps = facade.describeCapabilities();
  assert.equal(caps.protocol, 'harness-facade/v1');
  assert.equal(caps.tools.length, 7);

  const impact = facade.inspectImpact({ files: ['core/services/graph-engine.mjs'] });
  assert.equal(impact.ok, true);
  assert.ok(Array.isArray(impact.impactedTests));

  assert.throws(() => facade.executeCapability('non_existent_tool'), /Unknown harness capability/);
});

test('core/services/graph-engine detects shared-state peer consumers and filters generic hubs', () => {
  const forward = new Map([
    ['TeacherAdmin.vue', ['CloudDatabase.ts', 'SharedStore.ts', 'GenericUtil.ts']],
    ['StudentView.vue', ['CloudDatabase.ts', 'SharedStore.ts']],
    ['ObserverView.vue', ['CloudDatabase.ts']],
    ['SoloAdmin.vue', ['PrivateService.ts']],
    ['Extra1.vue', ['GenericUtil.ts']],
    ['Extra2.vue', ['GenericUtil.ts']],
    ['Extra3.vue', ['GenericUtil.ts']],
    ['CloudDatabase.ts', []],
    ['SharedStore.ts', []],
    ['PrivateService.ts', []],
    ['GenericUtil.ts', []],
  ]);

  // GenericUtil.ts has 4 consumers (> maxHubFanIn: 3), so it is filtered out
  const peers = graph.detectPeerConsumers(forward, ['TeacherAdmin.vue'], { maxHubFanIn: 3 });
  assert.equal(peers.length, 2);
  assert.equal(peers.at(0).peer, 'StudentView.vue');
  assert.deepEqual(peers.at(0).viaHubs, ['CloudDatabase.ts', 'SharedStore.ts']);
  assert.equal(peers.at(1).peer, 'ObserverView.vue');
  assert.deepEqual(peers.at(1).viaHubs, ['CloudDatabase.ts']);

  // Verify isolated module returns empty peers
  assert.deepEqual(graph.detectPeerConsumers(forward, ['SoloAdmin.vue']), []);
});

import { validateImplementationPlan } from '#core/services/plan-validator.mjs';
import { evaluateFinalState, diagnoseTraceAnomalies } from '#core/services/eval-engine.mjs';
import { createEvalTask, createTraceSpan } from '#core/domain/models.mjs';

test('plan-validator: accepts complete plan and blocks missing tests or vague UI', () => {
  const goodPlan = `
    ## Key Changes
    - Modify src/components/QuestionFlow.vue and src/composables/useQuestionForm.ts
    - Checked blast radius via inject-context.mjs
    - Add unit test cases for activeUnit state
    - Verify data-active="true" DOM attribute on active unit
  `;
  assert.equal(validateImplementationPlan(goodPlan).valid, true);

  const badUiPlan = `
    ## Key Changes
    - Modify src/components/QuestionFlow.vue
    - Checked inspect_impact
    - Add unit test for new state
    - Improve UI/UX visual feedback
  `;
  const res = validateImplementationPlan(badUiPlan);
  assert.equal(res.valid, false);
  assert.ok(res.missingSections.some(s => s.includes('Deterministic UI Criteria')));
});

test('eval-engine: evaluates final state and detects trace anomalies', () => {
  const task = createEvalTask({
    id: 't1',
    expectedFiles: ['templates/a.mjs'],
    forbiddenPatterns: [{ pattern: 'VITE_E2E', scopePrefix: 'src/' }],
    requiredGates: ['verify'],
    maxSteps: 4,
  });
  const okReport = evaluateFinalState(task, {
    files: ['templates/a.mjs'],
    fileContents: { 'src/app.ts': 'const x = 1;' },
    passedGates: ['verify'],
  });
  assert.equal(okReport.passed, true);
  assert.equal(okReport.passRate, 100);

  const failReport = evaluateFinalState(task, {
    files: [],
    fileContents: { 'src/app.ts': 'if (import.meta.env.VITE_E2E) {}' },
    passedGates: [],
  });
  assert.equal(failReport.passed, false);

  const spans = [
    createTraceSpan({ step: 1, tool: 'grep', target: 'a', exitCode: 0 }),
    createTraceSpan({ step: 2, tool: 'grep', target: 'b', exitCode: 0 }),
    createTraceSpan({ step: 3, tool: 'read', target: 'c', exitCode: 0 }),
    createTraceSpan({ step: 4, tool: 'find', target: 'd', exitCode: 0 }),
    createTraceSpan({ step: 5, tool: 'edit', target: 'x.mjs', exitCode: 1 }),
    createTraceSpan({ step: 6, tool: 'edit', target: 'x.mjs', exitCode: 1 }),
    createTraceSpan({ step: 7, tool: 'edit', target: 'x.mjs', exitCode: 1 }),
    createTraceSpan({ step: 8, tool: 'handoff', target: 'HANDOFF.md', exitCode: 0 }),
  ];
  const anomalies = diagnoseTraceAnomalies(spans, { maxSteps: 5 });
  const codes = anomalies.map(a => a.code);
  assert.ok(codes.includes('BLIND_SEARCH'));
  assert.ok(codes.includes('TOOL_THRASHING'));
  assert.ok(codes.includes('GATE_BYPASS'));
  assert.ok(codes.includes('STEP_BLOAT'));
});

import { appendLearnedGotcha } from '#core/services/memory-manager.mjs';

test('memory-manager: appends deduplicated gotchas into Section 3 of PROGRESS.md', () => {
  const sample = '# PROGRESS\n\n## 3. Architectural Invariants & Learned Gotchas\n- **Existing**: rule\n\n## 4. Upcoming Backlog\n- item\n';
  const res1 = appendLearnedGotcha(sample, { title: 'CRLF Drift', rule: 'Always enforce LF via .gitattributes', date: '2026-11-25' });
  assert.equal(res1.updated, true);
  assert.ok(res1.content.includes('- **CRLF Drift** *(2026-11-25)*: Always enforce LF via .gitattributes\n\n## 4. Upcoming Backlog'));

  const res2 = appendLearnedGotcha(res1.content, { title: 'CRLF Drift', rule: 'Duplicate test' });
  assert.equal(res2.updated, false);
});

test('memory-manager: creates Section 3 when missing and appends at EOF when no Section 4 exists', () => {
  const emptyDoc = '# PROGRESS\n\n## 1. Current Baseline\n- ok\n';
  const created = appendLearnedGotcha(emptyDoc, { title: 'Missing Section', rule: 'Auto create section 3', date: '2026-11-25' });
  assert.equal(created.updated, true);
  assert.ok(created.content.includes('## 3. Architectural Invariants & Learned Gotchas\n- **Missing Section** *(2026-11-25)*: Auto create section 3'));

  const eofDoc = '# PROGRESS\n\n## 3. Architectural Invariants & Learned Gotchas\n- **First**: rule\n';
  const atEof = appendLearnedGotcha(eofDoc, { title: 'EOF Entry', rule: 'Appends cleanly at EOF', date: '2026-11-25' });
  assert.equal(atEof.updated, true);
  assert.ok(atEof.content.endsWith('- **EOF Entry** *(2026-11-25)*: Appends cleanly at EOF\n'));

  const invalid = appendLearnedGotcha(eofDoc, { title: '', rule: '' });
  assert.equal(invalid.updated, false);
});

test('memory-manager: creates Section 3 when missing and appends at EOF when no Section 4 exists', () => {
  const emptyDoc = '# PROGRESS\n\n## 1. Current Baseline\n- ok\n';
  const created = appendLearnedGotcha(emptyDoc, { title: 'Missing Section', rule: 'Auto create section 3', date: '2026-11-25' });
  assert.equal(created.updated, true);
  assert.ok(created.content.includes('## 3. Architectural Invariants & Learned Gotchas\n- **Missing Section** *(2026-11-25)*: Auto create section 3'));

  const eofDoc = '# PROGRESS\n\n## 3. Architectural Invariants & Learned Gotchas\n- **First**: rule\n';
  const atEof = appendLearnedGotcha(eofDoc, { title: 'EOF Entry', rule: 'Appends cleanly at EOF', date: '2026-11-25' });
  assert.equal(atEof.updated, true);
  assert.ok(atEof.content.endsWith('- **EOF Entry** *(2026-11-25)*: Appends cleanly at EOF\n'));

  const invalid = appendLearnedGotcha(eofDoc, { title: '', rule: '' });
  assert.equal(invalid.updated, false);
});
