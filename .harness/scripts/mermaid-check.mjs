#!/usr/bin/env node
// Mermaid syntax check — detects unquoted node IDs that contain hyphens
// (the pattern that caused the Mermaid parse error in ARCHITECTURE.md).
// It scans all .md files in the repository for mermaid code blocks and
// reports any ` -->` edge whose label is wrapped in double quotes and
// contains a hyphen, which is unnecessary and triggers a parser error.

import fs from 'node:fs';
import path from 'node:path';

const IGNORE_DIRS = new Set(['node_modules', '.git', '.cache']);
const RE_MERMAID_FENCE = /^```mermaid[\s\S]*?^```/mi; // multiline, ignore case
// Pattern: --> followed by a double-quoted string that contains a hyphen
const RE_PROBLEMATIC_EDGE = /-->\s*"?([A-Za-z0-9_ -]+)"?\s*/;

function walkFilesSync(rootDir) {
  const results = [];
  function recurse(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        recurse(full);
      } else if (entry.name.endsWith('.md')) {
        results.push(full);
      }
    }
  }
  recurse(rootDir);
  return results;
}

function* extractMermaidBlocks(mdContent) {
  const matches = mdContent.match(RE_MERMAID_FENCE);
  if (!matches) return;
  for (const block of matches) {
    // strip the opening/closing fences
    const inner = block.replace(/^```mermaid\s*/i, '').replace(/\s*```$/i, '');
    yield inner;
  }
}

function checkBlock(blockContent, errors, filePath) {
  const lines = blockContent.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(RE_PROBLEMATIC_EDGE);
    if (m) {
      const quoted = m[1].replace(/^"|"$/g, '').trim();
      if (quoted.includes('-')) {
        errors.push({
          file: filePath,
          line: i + 1,
          message: 'Mermaid edge label contains a hyphen inside double quotes (potential syntax issue).',
          snippet: line.trim()
        });
      }
    }
  }
}

async function main() {
  const root = process.cwd();
  const errors = [];

  const mdPaths = walkFilesSync(root);
  for (const mdPath of mdPaths) {
    const content = fs.readFileSync(mdPath, 'utf8');
    for (const block of extractMermaidBlocks(content)) {
      checkBlock(block, errors, mdPath);
    }
  }

  if (errors.length === 0) {
    console.log('✅ No Mermaid syntax issues found.');
    process.exit(0);
  } else {
    console.log('🚨 Mermaid syntax errors:');
    for (const e of errors) {
      console.log(`  - ${e.file} (line ${e.line}): ${e.message}`);
      console.log(`    snippet: ${e.snippet}`);
    }
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Mermaid check failed with exception:', err);
  process.exit(1);
});