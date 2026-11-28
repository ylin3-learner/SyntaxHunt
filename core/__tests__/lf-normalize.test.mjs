import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLineEndings, hasCarriageReturn, toLF, toCRLF } from '#core/lib/lf-normalize.mjs';

// Test normalizeLineEndings - CRLF to LF
test('normalizeLineEndings converts CRLF to LF', () => {
  const input = 'line1\r\nline2\r\n';
  const result = normalizeLineEndings(input);
  assert.strictEqual(result, 'line1\nline2\n');
  assert.ok(!/\r/.test(result));
});

// Test normalizeLineEndings - lone CR to LF
test('normalizeLineEndings converts lone CR to LF', () => {
  const input = 'line1\rline2\r';
  const result = normalizeLineEndings(input);
  assert.strictEqual(result, 'line1\nline2\n');
  assert.ok(!/\r/.test(result));
});

// Test normalizeLineEndings - already LF
test('normalizeLineEndings preserves LF-only content', () => {
  const input = 'line1\nline2\n';
  const result = normalizeLineEndings(input);
  assert.strictEqual(result, 'line1\nline2\n');
});

// Test normalizeLineEndings - mixed endings
test('normalizeLineEndings handles mixed CRLF and lone CR', () => {
  const input = 'line1\r\nline2\rline3\r\n';
  const result = normalizeLineEndings(input);
  assert.strictEqual(result, 'line1\nline2\nline3\n');
  assert.ok(!/\r/.test(result));
});

// Test hasCarriageReturn - detects CRLF
test('hasCarriageReturn detects CRLF', () => {
  const result = hasCarriageReturn('line1\r\nline2');
  assert.strictEqual(result, true);
});

// Test hasCarriageReturn - no CR
test('hasCarriageReturn returns false for LF only', () => {
  const result = hasCarriageReturn('line1\nline2\n');
  assert.strictEqual(result, false);
});

// Test hasCarriageReturn - empty string
test('hasCarriageReturn returns false for empty string', () => {
  const result = hasCarriageReturn('');
  assert.strictEqual(result, false);
});

// Test toLF - convert to LF
test('toLF converts CRLF to LF', () => {
  const input = 'line1\r\nline2\r\n';
  const result = toLF(input);
  assert.strictEqual(result, 'line1\nline2\n');
  assert.ok(!/\r/.test(result));
});

// Test toCRLF - convert to CRLF
test('toCRLF converts LF to CRLF', () => {
  const input = 'line1\nline2\n';
  const result = toCRLF(input);
  assert.strictEqual(result, 'line1\r\nline2\r\n');
});