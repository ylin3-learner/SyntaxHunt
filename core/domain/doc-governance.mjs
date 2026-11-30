function deterministicHash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(16, '0');
}

export function adaptContextPure(reality, tokenBudget = 300, userRole = 'agent') {
  const totalFiles = reality?.physical?.totalFiles ?? 0;
  const ruleCount = reality?.semantic?.rulesSchema?.ruleCount ?? 0;
  const scale = totalFiles < 30 ? 'micro' : totalFiles < 100 ? 'small' : totalFiles < 300 ? 'medium' : 'large';
  const configs = {
    micro: { maxLevel: 2, budget: 150, threshold: 0.35 },
    small: { maxLevel: 3, budget: 250, threshold: 0.30 },
    medium: { maxLevel: 4, budget: 400, threshold: 0.25 },
    large: { maxLevel: 5, budget: 600, threshold: 0.20 }
  };
  const config = configs[scale];
  const level0 = {
    type: 'summary',
    content: `Doc governance [${reality?.mode || 'self'}] - ${totalFiles} files, ${ruleCount} rules`,
    tokenCount: 25,
    alwaysShow: true
  };
  const sections = [];
  if (ruleCount > 0) {
    sections.push({ title: 'Rules & Certifications', tokenCost: 40, relevance: Math.max(0.3, ruleCount / 20), expandable: true });
  }
  if (totalFiles > 20) {
    sections.push({ title: 'File Structure', tokenCost: 35, relevance: 0.8, expandable: true });
  }
  sections.push({ title: 'Context & Adaptation', tokenCost: 30, relevance: 0.6, expandable: true });
  const level1 = { type: 'headers', sections, totalTokenCost: sections.reduce((a, c) => a + c.tokenCost, 0) };
  return {
    userRole,
    scale,
    config,
    coldStart: { summary: level0, headers: level1, defaultLevel: 1 },
    progressive: { level0, level1, maxLevel: config.maxLevel, tokenBudget },
    metadata: { generatedAt: reality?.timestamp ?? 0 }
  };
}

export function cryptographicBindPure(reality, overrides = {}) {
  const totalFiles = reality?.physical?.totalFiles ?? 0;
  const ruleCount = reality?.semantic?.rulesSchema?.ruleCount ?? 0;
  const mode = reality?.mode || 'self';
  const canonicalDoc = String(overrides.docContent || '').replace(/\s+/g, ' ').trim();
  const docContentHash = deterministicHash(canonicalDoc);
  const hashInput = overrides.hashInput || [totalFiles, ruleCount, mode, docContentHash].join('|');
  const bindingHash = deterministicHash(hashInput);
  const bindingId = overrides.bindingId || `binding-${reality?.timestamp ?? 0}-${bindingHash.slice(0, 6)}`;
  const frontmatter = `---\nx-doc-binding: ${bindingHash}\nx-doc-content-hash: ${docContentHash}\nx-binding-id: ${bindingId}\n---\n`;
  return {
    bindingId,
    bindingHash,
    docContentHash,
    frontmatter,
    verifyBinding: (expectedHash) => expectedHash === bindingHash
  };
}

export function verifyDocGovernancePure(rulesState, docBindingCoverage = 100) {
  const errors = [];
  const warnings = [];
  const requiredRules = ['rule-doc-binding', 'rule-hci-pruning', 'rule-doc-coldstart'];
  const ruleKeys = rulesState?.rules ? Object.keys(rulesState.rules) : [];
  for (const r of requiredRules) {
    if (!ruleKeys.includes(r)) errors.push(`Missing RULES.json rule: ${r}`);
  }
  if (docBindingCoverage < 50) {
    warnings.push(`${Number(docBindingCoverage).toFixed(1)}% doc files have x-doc-binding (target: >= 50%)`);
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function computeDocDrift(currentReality, docSectionHashes = {}) {
  const drift = { added: [], removed: [], modified: [], ghost: [] };
  const expectedRefs = currentReality?.docBindingRefs || {};
  for (const [docFile, oldHash] of Object.entries(docSectionHashes)) {
    const expected = expectedRefs[docFile];
    if (!expected) {
      drift.ghost.push({ file: docFile, reason: 'GhostDocSection' });
    } else if (oldHash !== expected) {
      drift.modified.push({ file: docFile, reason: 'HashMismatch' });
    }
  }
  const codeSections = currentReality?.codeSectionRefs || {};
  for (const [codeFile, docRef] of Object.entries(codeSections)) {
    if (!docRef) {
      drift.added.push({ file: codeFile, reason: 'MissingDocCoverage' });
    }
  }
  return drift;
}
