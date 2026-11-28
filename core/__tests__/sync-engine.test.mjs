#!/usr/bin/env node
// Unit tests for core/services/sync-engine.mjs
import { sha256, generateManifestEntry, hasManifestChanged, computeBlastRadius } from '#core/services/sync-engine.mjs';

const TEST_CONTENT = 'test content for sync engine';
const NOW = new Date('2024-01-15T10:30:00Z');

console.log('=== Sync Engine Unit Tests ===\n');

let passed = 0;
let failed = 0;

// Test 1: sha256 produces consistent output
try {
  const hash1 = sha256(TEST_CONTENT);
  const hash2 = sha256(TEST_CONTENT);
  if (hash1 === hash2 && hash1.length === 64) {
    console.log('✅ sha256: consistent 64-char hex output');
    passed++;
  } else {
    console.error('❌ sha256: unexpected output', hash1, hash2);
    failed++;
  }
} catch (e) {
  console.error('❌ sha256: threw', e.message);
  failed++;
}

// Test 2: sha256 differs for different inputs
try {
  const hashDiff = sha256('different content');
  if (hashDiff !== sha256(TEST_CONTENT)) {
    console.log('✅ sha256: different inputs produce different hashes');
    passed++;
  } else {
    console.error('❌ sha256: same hash for different inputs');
    failed++;
  }
} catch (e) {
  console.error('❌ sha256: threw', e.message);
  failed++;
}

// Test 3: generateManifestEntry produces expected structure
try {
  const entry = generateManifestEntry({ filePath: 'test/path.mjs', content: TEST_CONTENT, now: NOW });
  if (entry.path === 'test/path.mjs' && entry.hash.length === 64 && entry.lastModified) {
    console.log('✅ generateManifestEntry: correct structure');
    passed++;
  } else {
    console.error('❌ generateManifestEntry: wrong structure', entry);
    failed++;
  }
} catch (e) {
  console.error('❌ generateManifestEntry: threw', e.message);
  failed++;
}

// Test 4: hasManifestChanged detects content change
try {
  const a = generateManifestEntry({ filePath: 'file.mjs', content: 'original', now: NOW });
  const b = generateManifestEntry({ filePath: 'file.mjs', content: 'modified', now: NOW });
  if (hasManifestChanged(a, b)) {
    console.log('✅ hasManifestChanged: detects content change');
    passed++;
  } else {
    console.error('❌ hasManifestChanged: should detect change');
    failed++;
  }
} catch (e) {
  console.error('❌ hasManifestChanged: threw', e.message);
  failed++;
}

// Test 5: hasManifestChanged returns false for same content
try {
  const a = generateManifestEntry({ filePath: 'file.mjs', content: 'same', now: NOW });
  const b = generateManifestEntry({ filePath: 'file.mjs', content: 'same', now: NOW });
  if (!hasManifestChanged(a, b)) {
    console.log('✅ hasManifestChanged: no change when content same');
    passed++;
  } else {
    console.error('❌ hasManifestChanged: should not detect change');
    failed++;
  }
} catch (e) {
  console.error('❌ hasManifestChanged: threw', e.message);
  failed++;
}

// Test 6: computeBlastRadius categorization
try {
  const prev = { 'a.mjs': { hash: 'abc', lastModified: '2024-01-01' }, 'b.mjs': { hash: 'def', lastModified: '2024-01-01' } };
  const curr = { 'a.mjs': { hash: 'abc', lastModified: '2024-01-01' }, 'c.mjs': { hash: 'ghi', lastModified: '2024-01-01' } };
  const { added, removed, changed } = computeBlastRadius(prev, curr);
  if (added.includes('c.mjs') && removed.includes('b.mjs') && changed.includes('a.mjs')) {
    console.log('✅ computeBlastRadius: correct categorization');
    passed++;
  } else {
    console.error('❌ computeBlastRadius: wrong categorization', { added, removed, changed });
    failed++;
  }
} catch (e) {
  console.error('❌ computeBlastRadius: threw', e.message);
  failed++;
}

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
process.exit(0);