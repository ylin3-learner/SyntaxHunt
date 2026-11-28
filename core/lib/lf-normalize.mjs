// Pure line-ending normalizer — enforces LF (\n) invariant
// Zero I/O side effects. Accepts string, returns normalized string with LF only.

/**
 * Normalize line endings to LF (\n only)
 * Strips CR (\r) characters and ensures consistent \n line endings.
 * @param {string} content - Raw content possibly with CRLF or mixed endings
 * @returns {string} Content with LF-only line endings
 */
export function normalizeLineEndings(content) {
  if (typeof content !== 'string') return String(content);
  // Replace CRLF (\r\n) first, then lone CR (\r), then ensure LF termination
  return content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Check if content contains any CR (\r) characters (CRLF or lone CR)
 * @param {string} content - Raw content to check
 * @returns {boolean} true if content contains any carriage return
 */
export function hasCarriageReturn(content) {
  if (typeof content !== 'string') return false;
  return /\r/.test(content);
}

/**
 * Convert mixed line endings to LF-only, preserving content structure
 * @param {string} content - Raw content
 * @returns {string} Content normalized to LF only
 */
export function toLF(content) {
  return normalizeLineEndings(content);
}

/**
 * Convert LF-only content to CRLF (\r\n)
 * @param {string} content - LF-only content
 * @returns {string} Content with CRLF line endings
 */
export function toCRLF(content) {
  return content.replace(/\n/g, '\r\n');
}