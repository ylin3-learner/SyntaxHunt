import test from 'node:test';
import assert from 'node:assert/strict';
import { planTopologicalMicroSprints } from '#core/domain/sprint-planner.mjs';

test('planTopologicalMicroSprints orders domain core before CLI and tests, and splits into micro-batches', () => {
  const files = [
    'core/__tests__/demo.test.mjs',
    '.harness/scripts/demo-cli.mjs',
    'core/domain/demo-model.mjs',
    'core/services/demo-service.mjs',
  ];
  const deps = {
    'core/services/demo-service.mjs': ['#core/domain/demo-model.mjs'],
    '.harness/scripts/demo-cli.mjs': ['#core/services/demo-service.mjs'],
    'core/__tests__/demo.test.mjs': ['#core/domain/demo-model.mjs'],
  };

  const plan = planTopologicalMicroSprints(files, deps, { maxFilesPerBatch: 2 });
  assert.equal(plan.totalSprints, 2);
  assert.deepEqual(plan.executionOrder, [
    'core/domain/demo-model.mjs',
    'core/services/demo-service.mjs',
    '.harness/scripts/demo-cli.mjs',
    'core/__tests__/demo.test.mjs',
  ]);
  assert.equal(plan.sprints.at(0).focusLayer, 'Pure Domain Core');
});
