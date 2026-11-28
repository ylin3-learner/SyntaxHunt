import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, getUtcTimestamp, relativeTime, ensureDate } from '#core/lib/timestamp.mjs';

// Test formatDate
test('formatDate formats a Date object correctly', () => {
  const date = new Date(Date.UTC(2024, 10, 15, 14, 30, 45));
  const result = formatDate(date);
  assert.strictEqual(result, '2024-11-15 14:30:45');
});

// Test formatDate with null/undefined
test('formatDate handles null gracefully', () => {
  const result = formatDate(null);
  assert.strictEqual(typeof result, 'string');
});

// Test getUtcTimestamp
test('getUtcTimestamp returns ISO string', () => {
  const result = getUtcTimestamp();
  assert.ok(result.endsWith('Z') || result.includes('T'));
});

// Test relativeTime - days
test('relativeTime calculates days', () => {
  const result = relativeTime(new Date(Date.now() - 86400000), new Date());
  assert.strictEqual(result, '1 day ago');
});

// Test relativeTime - hours
test('relativeTime calculates hours', () => {
  const result = relativeTime(new Date(Date.now() - 3600000), new Date());
  assert.strictEqual(result, '1 hour ago');
});

// Test relativeTime - minutes
test('relativeTime calculates minutes', () => {
  const result = relativeTime(new Date(Date.now() - 60000), new Date());
  assert.strictEqual(result, '1 minute ago');
});

// Test relativeTime - seconds
test('relativeTime calculates seconds', () => {
  const result = relativeTime(new Date(Date.now() - 5000), new Date());
  assert.strictEqual(result, '1 second ago');
});

// Test ensureDate with valid Date
test('ensureDate returns Date object', () => {
  const result = ensureDate(new Date());
  assert.ok(result instanceof Date);
});

// Test ensureDate with null
test('ensureDate handles null', () => {
  const result = ensureDate(null);
  assert.ok(result instanceof Date);
});

// Test ensureDate with invalid
test('ensureDate handles invalid input', () => {
  const result = ensureDate('invalid');
  assert.ok(result instanceof Date);
});