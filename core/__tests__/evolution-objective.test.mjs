import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcWorkingSetEntropy,
  evaluateGenome,
  compareGenomes,
} from '#core/domain/evolution-objective.mjs';

test('calcWorkingSetEntropy computes IPS-weighted entropy and handles edge cases', () => {
  assert.equal(calcWorkingSetEntropy([]), 0);
  const entropy = calcWorkingSetEntropy([
    { tokenCost: 500, decayedHitRate: 1.0, positionIndex: 0 },
    { tokenCost: 500, decayedHitRate: 0.0, positionIndex: 0 },
  ], 1000);
  assert.equal(entropy, 0.5);
});

test('evaluateGenome accepts valid upgrade with entropy regularization', () => {
  const score = evaluateGenome({
    alignScore: 0.85,
    pageEntropy: 0.2,
    jgBefore: 70,
    jgAfter: 72,
    dvVerdict: 'KEEP_SIMPLE',
    ablationFlags: { useReflexiveJgGuard: true, useHalfLifeMetabolism: true },
    lambda: 0.15,
  });
  assert.equal(score, 0.82);
  const cmp = compareGenomes(score, 0.80);
  assert.equal(cmp.accepted, true);
  assert.equal(cmp.delta, 0.02);
});

test('evaluateGenome returns -Infinity when J(G) degrades or D(v) flags over-engineering', () => {
  const jgFail = evaluateGenome({
    alignScore: 0.95,
    pageEntropy: 0.1,
    jgBefore: 75,
    jgAfter: 74,
    dvVerdict: 'KEEP_SIMPLE',
  });
  assert.equal(jgFail, -Infinity);
  assert.equal(compareGenomes(jgFail, 0.5).accepted, false);

  const dvFail = evaluateGenome({
    alignScore: 0.95,
    pageEntropy: 0.1,
    jgBefore: 75,
    jgAfter: 78,
    dvVerdict: 'INTRODUCE_STRATEGY_PATTERN',
  });
  assert.equal(dvFail, -Infinity);
});

test('evaluateGenome bypasses guards and decay when ablation flags are false', () => {
  const score = evaluateGenome({
    alignScore: 0.90,
    pageEntropy: 0.2,
    jgBefore: 75,
    jgAfter: 60,
    dvVerdict: 'INTRODUCE_FACTORY',
    ablationFlags: { useReflexiveJgGuard: false, useHalfLifeMetabolism: false },
  });
  assert.equal(score, 0.9);
});
