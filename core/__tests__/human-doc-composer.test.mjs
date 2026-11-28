import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHumanDocBlueprint } from '#core/domain/human-doc-composer.mjs';

test('buildHumanDocBlueprint caps quick-start commands at 4 and flags >12 rows for <details> folding', () => {
  const intents = [
    { intent: 'Start', terminalCmd: 'npm run go', aiChatTrigger: 'go', outcome: 'Init workspace' },
    { intent: 'Check', terminalCmd: 'npm run check', aiChatTrigger: 'check', outcome: 'Run gates' },
    { intent: 'Ship', terminalCmd: 'npm run ship', aiChatTrigger: 'ship', outcome: 'Commit safely' },
    { intent: 'Cloak', terminalCmd: 'npm run cloak', aiChatTrigger: 'cloak', outcome: 'Build stealth' },
    { intent: 'Extra', terminalCmd: 'npm run extra', aiChatTrigger: 'extra', outcome: 'Should be capped' },
  ];
  const deepRows = Array.from({ length: 15 }, (_, i) => `mod-${i}.mjs`);

  const res = buildHumanDocBlueprint({
    projectName: 'demo-app',
    oneLiner: 'Fast web service',
    intentCommands: intents,
    deepInventoryRows: deepRows,
    lang: 'en',
  });

  assert.equal(res.topIntents.length, 4);
  assert.equal(res.shouldFoldInventory, true);
  assert.match(res.markdownSkeleton, /Run in Terminal \(CLI\)/);
  assert.match(res.markdownSkeleton, /Type in AI Chat/);
});
