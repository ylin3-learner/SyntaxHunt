#!/usr/bin/env node
// Thin CLI wrapper — injects context & resolves blast-radius tests
import fs from 'node:fs';
import path from 'node:path';
import { resolveHarnessPaths } from './lib/paths.mjs';
import { detectPeerConsumers } from '../../core/services/graph-engine.mjs';
import { appendTraceSpan } from './trace-logger.mjs';
import { noiseFactor } from '../../core/domain/pure-functions.mjs';
import { shallowMergeBase, filterNoiseWeights } from '../../core/lib/env-profile.mjs';

const paths = resolveHarnessPaths();

const TEST_FILE_REGEX = /(?:__tests__\/.+\.(?:mjs|js|ts|tsx|jsx)$|\.(?:test|spec)\.(?:mjs|js|ts|tsx|jsx)$)/;

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return {};
  }
}

function norm(p) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^#core\//, 'core/');
}

export function resolveTargetedContext(root = paths.projectRoot, rawTargets = []) {
  const manifest = readJson(path.join(root, '.cartographer', 'manifest.json'));
  const risks = readJson(path.join(root, '.cartographer', 'risks.json'));
  const filesMap = manifest.files || {};
  const allFiles = Object.keys(filesMap).map(norm);

  // Build bidirectional reverse-dependency map (who imports whom)
  const reverseDeps = new Map();
  for (const f of allFiles) reverseDeps.set(f, new Set());
  for (const [fRaw, entry] of Object.entries(filesMap)) {
    const f = norm(fRaw);
    for (const impRaw of (entry.imports || [])) {
      const imp = norm(impRaw);
      if (reverseDeps.has(imp)) reverseDeps.get(imp).add(f);
    }
    for (const parentRaw of (entry.importedBy || [])) {
      const parent = norm(parentRaw);
      if (reverseDeps.has(f)) reverseDeps.get(f).add(parent);
    }
  }

  const startFiles = rawTargets.map(norm).filter(Boolean);
  const visited = new Set();
  const queue = [...startFiles];
  while (queue.length > 0) {
    const curr = queue.shift();
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const dependent of (reverseDeps.get(curr) || [])) {
      if (!visited.has(dependent)) queue.push(dependent);
    }
  }
  const impactedFiles = [...visited];
  const forwardMap = new Map();
  for (const [fRaw, entry] of Object.entries(filesMap)) {
    forwardMap.set(norm(fRaw), (entry.imports || []).map(norm));
  }
  const syncPeers = detectPeerConsumers(forwardMap, startFiles);

  // Resolve impacted test files across JS/TS/React/Vue conventions
  const testFiles = allFiles.filter(f => TEST_FILE_REGEX.test(f));
  const matchedTests = new Set();
  for (const tf of testFiles) {
    const entry = filesMap[tf] || filesMap[tf.replace(/\//g, '\\')] || {};
    const tfImports = (entry.imports || []).map(norm);
    if (impactedFiles.some(imp => imp === tf || tfImports.includes(imp))) {
      matchedTests.add(tf);
      continue;
    }
    for (const imp of impactedFiles) {
      const stem = path.basename(imp, path.extname(imp));
      if (stem && new RegExp(`(?:^|/)${stem}\\.(?:test|spec)\\.`).test(tf)) {
        matchedTests.add(tf);
      }
      const impDir = path.dirname(imp);
      const tfDir = path.dirname(tf);
      if (tfDir.endsWith('__tests__')) {
        const domainRoot = path.dirname(tfDir);
        if (domainRoot !== '.' && (impDir === domainRoot || impDir.startsWith(domainRoot + '/'))) {
          matchedTests.add(tf);
        }
      }
    }
  }

  const dirWeights = {};
  for (const [fRaw, entry] of Object.entries(filesMap)) {
    const f = norm(fRaw);
    if (impactedFiles.includes(f)) {
      dirWeights[f] = noiseFactor(f);
    }
  }
  const envProfilePath = path.join(paths.projectRoot, '.cartographer', 'env-profile.json');
  let envProfile = {};
  if (fs.existsSync(envProfilePath)) {
    try { envProfile = JSON.parse(fs.readFileSync(envProfilePath, 'utf8')); } catch (_) {}
  }
  // Filter noise directories before merging
  const filteredDirWeights = filterNoiseWeights(dirWeights, [
    'templates/', 'node_modules/', '.cartographer/', 'dist/'
  ]);
  // Shallow merge: only add new keys, never overwrite existing directoryWeights
  envProfile.directoryWeights = shallowMergeBase(
    envProfile.directoryWeights || {},
    filteredDirWeights,
    ['templates/', 'node_modules/', '.cartographer/', 'dist/'],
    envProfile.updatedAt ? new Date(envProfile.updatedAt) : undefined
  );
  envProfile.updatedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(envProfilePath), { recursive: true });
  fs.writeFileSync(envProfilePath, JSON.stringify(envProfile, null, 2) + '\n', 'utf8');
  // --- DO NOT write to RULES.json; verify.mjs intercepts schema pollution ---

  return {
    targetFiles: startFiles,
    impactedFiles,
    impactedTests: [...matchedTests],
    syncPeers,
    manifest,
    risks,
    directoryWeights: dirWeights
  };
}

function main() {
  const ROOT = paths.projectRoot;
  const TESTS_ONLY = process.argv.includes('--tests-only');
  const JSON_OUT = process.argv.includes('--json');
  const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
  const targetFiles = args.map(f => f.trim()).filter(Boolean);

  if (targetFiles.length === 0) {
    console.error('Usage: node inject-context.mjs [--tests-only] [--json] <file1> [file2 ...]');
    process.exit(1);
  }

  const ctx = resolveTargetedContext(ROOT, targetFiles);
  appendTraceSpan(ROOT, { tool: "inject-context", target: targetFiles.join(","), exitCode: 0 });

  if (TESTS_ONLY) {
    console.log(ctx.impactedTests.join(' '));
    process.exit(0);
  }

  if (JSON_OUT) {
    console.log(JSON.stringify({
      targetFiles: ctx.targetFiles,
      impactedFiles: ctx.impactedFiles,
      impactedTests: ctx.impactedTests,
      syncPeers: ctx.syncPeers,
    }, null, 2));
    process.exit(0);
  }

  console.log('# Impact Analysis Context');
  for (const file of ctx.targetFiles) {
    const key = Object.keys(ctx.manifest.files || {}).find(k => norm(k) === file) || file;
    const node = ctx.manifest.files?.[key] || { imports: [], importedBy: [] };
    const riskInfo = ctx.risks?.files?.[key] || ctx.risks?.[key];
    console.log('## Target: ' + file);
    if (riskInfo) {
      console.log('- **Risk Score**: ' + (riskInfo.score ?? 'N/A') + ' (' + ((riskInfo.reasons || []).join(', ') || 'standard') + ')');
    }
    console.log('- **Direct Imports (' + (node.imports || []).length + ')**: ' + ((node.imports || []).map(i => '`' + i + '`').join(', ') || 'None'));
    console.log('- **Blast Radius Files (' + ctx.impactedFiles.length + ')**: ' + (ctx.impactedFiles.map(i => '`' + i + '`').join(', ') || 'None'));
    console.log('- **Impacted Tests (' + ctx.impactedTests.length + ')**: ' + (ctx.impactedTests.map(t => '`' + t + '`').join(', ') || 'None'));
    const peerStr = (ctx.syncPeers || []).map(p => '`' + p.peer + '` (via ' + p.viaHubs.map(h => '`' + h + '`').join(', ') + ')').join(', ') || 'None';
    console.log('- **Shared-State Sync Peers (' + (ctx.syncPeers || []).length + '):** ' + peerStr);
  }
  console.log('');
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('inject-context.mjs')) {
  main();
}
