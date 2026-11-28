/**
 * Pure External Memory Manager for PROGRESS.md Gotchas (Zero-Dependency)
 * Enforces sliding-window cap (default 15 active items) to prevent metadata bloat.
 * @module core/services/memory-manager
 */
export function appendLearnedGotcha(
  markdownContent = '',
  { title = '', cause = '', rule = '', scope = '', date, maxActive = 15 } = {}
) {
  const cleanTitle = String(title || '').trim();
  const cleanCause = String(cause || '').trim();
  const cleanRule = String(rule || '').trim();
  const cleanScope = String(scope || '').trim();

  if (cleanTitle.length < 5 || cleanRule.length < 15) {
    return {
      updated: false,
      invalid: true,
      archivedItems: [],
      reason: 'Quality Gate Rejected: title (>=5 chars) and rule (>=15 chars) are required.',
      content: markdownContent,
    };
  }

  if (/^(fix|update|bug|test|misc)$/i.test(cleanTitle) || /^(fix bug|updated|fixed)$/i.test(cleanRule)) {
    return {
      updated: false,
      invalid: true,
      archivedItems: [],
      reason: 'Quality Gate Rejected: Gotcha title/rule is too vague. State concrete root cause and invariant.',
      content: markdownContent,
    };
  }

  const norm = String(markdownContent || '').replace(/\r?\n/g, '\n');
  const stamp = date || new Date().toISOString().slice(0, 10);
  const scopeTag = cleanScope ? `[${cleanScope}] ` : '';
  const causePart = cleanCause ? `Cause: ${cleanCause} -> Rule: ` : '';
  const bullet = `- **${scopeTag}${cleanTitle}** *(${stamp})*: ${causePart}${cleanRule}`;

  // Idempotency check: prevent duplicate gotcha titles
  const dupRegex = new RegExp(`^- \\*\\*(?:\\[[^\\]]+\\]\\s*)?${cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\*\\*`, 'im');
  if (dupRegex.test(norm)) {
    return { updated: false, invalid: false, archivedItems: [], reason: `Gotcha \"${cleanTitle}\" already exists in PROGRESS.md.`, content: norm };
  }

  const sectionHeaderRegex = /^##\s+3\.\s+Architectural Invariants & Learned Gotchas.*$/m;
  const match = norm.match(sectionHeaderRegex);

  const causePartOr = (c) => c;

  if (!match) {
    const appended = `${norm.trimEnd()}\n\n## 3. Architectural Invariants & Learned Gotchas\n${bullet}\n`;
    return { updated: true, invalid: false, archivedItems: [], reason: 'Created Gotchas section and appended entry.', content: appended };
  }

  const startIdx = match.index + match.length;
  const rest = norm.slice(startIdx);
  const nextSectionMatch = rest.match(/\n##\s+/);
  const sectionBody = nextSectionMatch ? rest.slice(0, nextSectionMatch.index) : rest;
  const afterSection = nextSectionMatch ? `\n${rest.slice(nextSectionMatch.index)}` : '\n';

  const existingBullets = sectionBody
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.startsWith('- '));

  const allBullets = [...existingBullets, bullet];
  const archivedItems = allBullets.length > maxActive ? allBullets.slice(0, allBullets.length - maxActive) : [];
  const activeBullets = allBullets.slice(-maxActive);

  const beforeSection = norm.slice(0, startIdx);
  const rebuilt = `${beforeSection}\n${activeBullets.join('\n')}${afterSection}`;

  return {
    updated: true,
    invalid: false,
    archivedItems,
    reason: archivedItems.length > 0
      ? `Appended \"${cleanTitle}\" and archived ${archivedItems.length} oldest item(s) (cap: ${maxActive}).`
      : `Appended gotcha \"${cleanTitle}\" to Section 3 (${activeBullets.length}/${maxActive}).`,
    content: rebuilt,
  };
}
