import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  scanProgressiveRuleManifest,
  recordCommitMetabolism,
  pruneColdRules,
} from '../../.harness/scripts/rule-metabolism.mjs';

test('rule-metabolism tracks progressive index, applies half-life decay, and prunes cold rules', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-meta-'));
  try {
    fs.mkdirSync(path.join(tmpDir, '.clinerules'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, '.harness', 'state'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, '.harness', 'state', 'genome-config.json'), JSON.stringify({
      ablationFlags: { useHalfLifeMetabolism: true },
      weights: { halfLifeDecayFactor: 0.9, decayIntervalCommits: 2, pruneThresholdScore: -2.0 },
    }));

    fs.writeFileSync(path.join(tmpDir, '.clinerules', '01-good.md'), '# Good Rule\n- Always verify\n');
    fs.writeFileSync(path.join(tmpDir, '.clinerules', '99-noisy.md'), '# Noisy Rule\n- Obsolete tip\n');

    const manifest = scanProgressiveRuleManifest(tmpDir);
    assert.equal(manifest.length, 2);

    // 1st commit: green pass -> +1
    recordCommitMetabolism(tmpDir, { hadIntervention: false, touchedRules: ['01-good.md'] });
    // 2nd commit (triggers decay * 0.9) + intervention on 99-noisy.md
    recordCommitMetabolism(tmpDir, { hadIntervention: true, touchedRules: ['99-noisy.md'] });
    // Push 99-noisy.md below -2.0
    recordCommitMetabolism(tmpDir, { hadIntervention: true, touchedRules: ['99-noisy.md'] });
    recordCommitMetabolism(tmpDir, { hadIntervention: true, touchedRules: ['99-noisy.md'] });

    const pruned = pruneColdRules(tmpDir);
    assert.equal(pruned.length, 1);
    assert.equal(pruned[0].ruleId, '99-noisy.md');
    assert.equal(fs.existsSync(path.join(tmpDir, '.clinerules', '99-noisy.md')), false);
    assert.equal(fs.existsSync(path.join(tmpDir, '.harness', 'state', 'archive-rules', '99-noisy.md')), true);

    const claudeMd = fs.readFileSync(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    assert.match(claudeMd, /01-good\.md/);
    assert.doesNotMatch(claudeMd, /99-noisy\.md/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
