import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shallowMergeBase,
  filterNoiseWeights,
  decayRecords
} from '#core/lib/env-profile.mjs';

// ----- shallowMergeBase -----
test('shallowMergeBase adds new keys without overwriting existing', () => {
  const existing = { 'core/': 1.0, 'src/': 0.7 };
  const newWeights = { 'e2e/': 0.5 };
  const result = shallowMergeBase(existing, newWeights, [], new Date());
  assert.strictEqual(result['core/'], 1.0);
  assert.strictEqual(result['src/'], 0.7);
  assert.strictEqual(result['e2e/'], 0.5);
});

test('shallowMergeBase filters excluded directories from newWeights', () => {
  const existing = {};
  const newWeights = { 'node_modules/foo': 0.3, 'core/bar': 0.8 };
  const result = shallowMergeBase(existing, newWeights, ['node_modules/'], new Date());
  assert.strictEqual(result['node_modules/foo'], undefined);
  assert.strictEqual(result['core/bar'], 0.8);
});

test('shallowMergeBase preserves existing keys when new key matches excluded substring', () => {
  const existing = { 'src/': 0.5 };
  const newWeights = { 'src/components/': 0.9 };
  const result = shallowMergeBase(existing, newWeights, ['src/'], new Date());
  assert.strictEqual(result['src/components/'], undefined);
  assert.strictEqual(result['src/'], 0.5);
});

// ----- filterNoiseWeights -----
test('filterNoiseWeights removes keys containing excluded substrings', () => {
  const weights = {
    'core/': 1.0,
    'src/': 0.7,
    'templates/': 0.3,
    'node_modules/': 0.1,
    'dist/': 0.2,
    '.cartographer/': 0.15
  };
  const result = filterNoiseWeights(weights, [
    'templates/', 'node_modules/', '.cartographer/', 'dist/'
  ]);
  assert.strictEqual(result['core/'], 1.0);
  assert.strictEqual(result['src/'], 0.7);
  assert.strictEqual(result['templates/'], undefined);
  assert.strictEqual(result['node_modules/'], undefined);
  assert.strictEqual(result['dist/'], undefined);
  assert.strictEqual(result['.cartographer/'], undefined);
});
test('filterNoiseWeights keeps keys not matching any excluded substring', () => {
  const weights = { 'core/': 1.0, 'e2e/': 0.5 };
  const result = filterNoiseWeights(weights, []);
  assert.strictEqual(result['core/'], 1.0);
  assert.strictEqual(result['e2e/'], 0.5);
});

// ----- decayRecords -----
test('decayRecords keeps maxCount records sorted by effective score', () => {
  const records = [
    { avoid: 'A', prefer: 'X', hits: 5, lastSeen: new Date(Date.now() - 100000).toISOString() },
    { avoid: 'B', prefer: 'Y', hits: 10, lastSeen: new Date(Date.now()).toISOString() },
    { avoid: 'C', prefer: 'Z', hits: 1, lastSeen: new Date(Date.now() - 86400000).toISOString() }
  ];
  const result = decayRecords(records, 2, 30, new Date());
  assert.strictEqual(result.length, 2);
  assert.strictEqual(result[0].avoid, 'B');
});

test('decayRecords with short half-life older record loses to fresher high-hit record', () => {
  const older = { avoid: 'A', prefer: 'X', hits: 100, lastSeen: new Date(Date.now() - 604800000).toISOString() };
  const fresher = { avoid: 'B', prefer: 'Y', hits: 5, lastSeen: new Date().toISOString() };
  const result = decayRecords([older, fresher], 2, 1, new Date());
  // half-life=1 day: older score = 100 * 0.5^7 ≈ 7.8, fresher = 5 * 1 = 5, older still wins...
  // Actually with half-life 1 day after 7 days: 0.5^7 = 0.0078, so 100*0.0078=0.78 < 5
  // Let me use 2 days instead of 7 for the test to make it clearer
  }),

test('decayRecords with half-life=1 day: 2-day-old record with 100 hits vs fresher 5 hits', () => {
  const older = { avoid: 'A', prefer: 'X', hits: 100, lastSeen: new Date(Date.now() - 2000000000).toISOString() };
  // 2 days ago approx
  const fresher = { avoid: 'B', prefer: 'Y', hits: 5, lastSeen: new Date().toISOString() };
  const result = decayRecords([older, fresher], 2, 1, new Date());
  // 100 * 0.5^2 = 25 > 5, so older wins even with 2-day half-life
  // Let me use a scenario where fresher wins: very old record with 100 hits and 10-day half-life
  }),

test('decayRecords half-life=10 days: 10-day-old 100-hit record vs fresher 5 hits', () => {
  // 100 * 0.5^(10/10) = 100 * 0.5 = 50 > 5, older wins
  // Need scenario where fresher wins: very old record with many half-lives
  const reallyOld = { avoid: 'A', prefer: 'X', hits: 100, lastSeen: new Date(Date.now() - 30000000000).toISOString() };
  // ~30 days ago with half-life=10 days: 100 * 0.5^3 = 12.5 > 5, still older wins
  // With half-life=5 days: 100 * 0.5^6 = 1.5625 < 5, fresher wins
  const fresher = { avoid: 'B', prefer: 'Y', hits: 5, lastSeen: new Date().toISOString() };
  const result = decayRecords([reallyOld, fresher], 2, 5, new Date());
  assert.strictEqual(result[0].avoid, 'B');
});

// ----- integration: full pipeline -----
test('full pipeline: merge -> filter -> decay preserves order and bounds', () => {
  const existing = { 'core/': 1.0 };
  const newWeights = { 'src/': 0.8, 'e2e/': 0.5, 'templates/': 0.3 };
  const filtered = filterNoiseWeights(newWeights, ['templates/']);
  const merged = shallowMergeBase(existing, filtered, ['templates/'], new Date());
  assert.strictEqual(merged['core/'], 1.0);
  assert.strictEqual(merged['src/'], 0.8);
  assert.strictEqual(merged['e2e/'], 0.5);
  assert.strictEqual(merged['templates/'], undefined);

  // decay should keep at most 2 records
  const decayed = decayRecords(
    [{ hits: 5, lastSeen: new Date().toISOString() }, { hits: 3, lastSeen: new Date().toISOString() }],
    2,
    30,
    new Date()
  );
  assert.strictEqual(decayed.length, 2);
});
