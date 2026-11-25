/**
 * Pure External Memory Manager for PROGRESS.md Gotchas (Zero-Dependency)
 * @module core/services/memory-manager
 */

export function appendLearnedGotcha(markdownContent = '', { title = '', rule = '', date } = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanRule = String(rule || '').trim();
  if (!cleanTitle || !cleanRule) {
    return { updated: false, reason: 'Both title and rule are required.', content: markdownContent };
  }

  const norm = String(markdownContent || '').replace(/\r?\n/g, '\n');
  const stamp = date || new Date().toISOString().slice(0, 10);
  const bullet = `- **${cleanTitle}** *(${stamp})*: ${cleanRule}`;

  // Idempotency check: prevent duplicate gotcha titles
  const dupRegex = new RegExp(`^- \\*\\*${cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*`, 'im');
  if (dupRegex.test(norm)) {
    return { updated: false, reason: `Gotcha "${cleanTitle}" already exists in PROGRESS.md.`, content: norm };
  }

  const sectionHeaderRegex = /^##\s+3\.\s+Architectural Invariants & Learned Gotchas.*$/m;
  const match = norm.match(sectionHeaderRegex);

  if (!match) {
    const appended = `${norm.trimEnd()}\n\n## 3. Architectural Invariants & Learned Gotchas\n${bullet}\n`;
    return { updated: true, reason: 'Created Gotchas section and appended entry.', content: appended };
  }

  const startIdx = match.index + match[0].length;
  const rest = norm.slice(startIdx);
  const nextSectionMatch = rest.match(/\n##\s+/);

  if (nextSectionMatch) {
    const insertPos = startIdx + nextSectionMatch.index;
    const before = norm.slice(0, insertPos).replace(/\n+$/, '');
    const after = norm.slice(insertPos);
    return {
      updated: true,
      reason: `Appended gotcha "${cleanTitle}" to Section 3.`,
      content: `${before}\n${bullet}\n${after}`,
    };
  }

  return {
    updated: true,
    reason: `Appended gotcha "${cleanTitle}" to end of PROGRESS.md.`,
    content: `${norm.trimEnd()}\n${bullet}\n`,
  };
}
