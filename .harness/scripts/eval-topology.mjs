#!/usr/bin/env node
// Thin CLI wrapper — Two-Level Superpixel Zoom, Git-Churn Gradient & Design Pattern Classifier
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  classifyPatternNeed,
  evaluateArchitecturalTaste,
  rankClusterGradientNodes,
} from '#core/services/topology-evaluator.mjs';

const ROOT = process.cwd();
const CART_DIR = path.join(ROOT, '.cartographer');
const manifestPath = path.join(CART_DIR, 'manifest.json');
const clustersPath = path.join(CART_DIR, 'clusters.json');

function readJson(p, fallback) {
  if (!fs.existsSync(p)) return fallback;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}

function collectGitChurn(rootDir, maxCommits = 80) {
  const churn = {};
  try {
    const out = execFileSync('git', ['log', '-n', String(maxCommits), '--name-only', '--pretty=format:'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    for (const line of out.split(/\r?\n/)) {
      const f = line.trim().replace(/\\/g, '/');
      if (f) churn[f] = (churn[f] || 0) + 1;
    }
  } catch (_) {}
  return churn;
}

const clusters = readJson(clustersPath, {});

// 1. O(1) birth-time hierarchical superpixel marking: --mark=src/billing/invoice.ts=Domain/Billing
const markArgs = process.argv.filter(a => a.startsWith('--mark='));
if (markArgs.length > 0) {
  for (const m of markArgs) {
    const kv = m.slice('--mark='.length);
    const eqIdx = kv.indexOf('=');
    if (eqIdx > 0) {
      const mod = kv.slice(0, eqIdx).trim().replace(/\\/g, '/');
      const cluster = kv.slice(eqIdx + 1).trim();
      clusters[mod] = cluster;
    }
  }
  fs.mkdirSync(CART_DIR, { recursive: true });
  fs.writeFileSync(clustersPath, JSON.stringify(clusters, null, 2) + '\n', 'utf8');
  console.log(`[eval-topology] Marked ${markArgs.length} module(s) in .cartographer/clusters.json.`);
  process.exit(0);
}

const manifest = readJson(manifestPath, { files: {} });
const churnMap = collectGitChurn(ROOT);
const forward = new Map();
for (const [f, entry] of Object.entries(manifest.files || {})) {
  const normF = f.replace(/\\/g, '/');
  forward.set(normF, (entry.imports || []).map(i => i.replace(/\\/g, '/').replace(/^#core\//, 'core/')));
}

const jsonOut = process.argv.includes('--json');

// 2. Design Pattern Classifier on a specific file: --classify=<file>
const classifyArg = process.argv.find(a => a.startsWith('--classify='));
if (classifyArg) {
  const targetFile = classifyArg.slice('--classify='.length).trim().replace(/\\/g, '/');
  const fullPath = path.join(ROOT, targetFile);
  const code = fs.existsSync(fullPath) ? fs.readFileSync(fullPath, 'utf8') : '';
  const indexedMeta = manifest.files?.[targetFile] || manifest.files?.[targetFile.replace(/\//g, "\\")];
  const branchCount = typeof indexedMeta?.branchCount === "number"
    ? indexedMeta.branchCount
    : (code.match(/\b(if|else if|case)\b/g) || []).length;
  const touchesExternalSdk = /from\s+['"](?!\.|#|\node:)/.test(code);
  const deps = forward.get(targetFile) || [];
  let degIn = 0;
  for (const [, list] of forward.entries()) {
    if (list.includes(targetFile)) degIn++;
  }
  const result = classifyPatternNeed({
    nodeId: targetFile,
    branchCount,
    churn: churnMap[targetFile] || 0,
    degIn,
    crossClusterOut: deps.length,
    touchesExternalSdk,
  });
  if (jsonOut) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(`## Design Pattern Classifier D(v): [${result.decision}] (Score: ${result.score}/100)`);
    console.log(`- Target: ${result.nodeId}`);
    console.log(`- Recommendation: ${result.recommendedPattern}`);
    console.log(`- Rationale: ${result.rationale}`);
  }
  process.exit(0);
}

// 3. Two-level Google-Maps-style zoom: --zoom=Domain or --zoom=Domain/Billing (alias: --target-cluster=)
const zoomArg = process.argv.find(a => a.startsWith('--zoom=') || a.startsWith('--target-cluster='));
if (zoomArg) {
  const targetCluster = zoomArg.split('=').slice(1).join('=').trim();
  const ranked = rankClusterGradientNodes(forward, clusters, { targetCluster, churnMap });
  const focalNode = ranked.at(0) || null;
  if (jsonOut) {
    console.log(JSON.stringify({ targetCluster, focalNode, topCandidates: ranked.slice(0, 5) }, null, 2));
  } else {
    console.log(`## Superpixel Zoom [${targetCluster}] (W_final = W_topo * (1 + 0.35 * ln(1 + Churn)))`);
    if (!focalNode) console.log('No modules found in this superpixel.');
    else {
      console.log(`🎯 Focal Nerve Center (--target): ${focalNode.id} (W_final: ${focalNode.gradientWeight}, W_topo: ${focalNode.wTopo}, Churn: ${focalNode.churn})`);
      for (const c of ranked.slice(1, 5)) {
        console.log(`   - ${c.id} [${c.cluster}] (W_final: ${c.gradientWeight}, Churn: ${c.churn})`);
      }
    }
  }
  process.exit(0);
}

// 4. Default: Global Taste Objective Function J(G) with soft-warning threshold classifier
const thresholdArg = process.argv.find(a => a.startsWith('--threshold='));
const threshold = thresholdArg ? Number(thresholdArg.split('=').at(1)) : 55;
const report = evaluateArchitecturalTaste(forward, clusters, { churnMap, threshold });

if (jsonOut) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`## Architectural Taste Objective J(G): ${report.score}/100 [${report.verdict}] (threshold: ${threshold})`);
  console.log(`- Modularity Q(G,C): ${report.metrics.modularity} | Motif Ratio: ${report.metrics.motifRatio} | Cycle Penalty: ${report.metrics.cyclePenalty} | Sprawl Penalty: ${report.metrics.sprawlPenalty}`);
  const macros = Object.entries(report.macroSummary).map(([m, info]) => `${m}(${info.nodes} files, ${info.subClusters.length} sub)`).join(', ');
  if (macros) console.log(`- Macro Superpixels: ${macros}`);
  if (report.belowThreshold) {
    console.log(`⚠️  [Soft Warning] Score ${report.score} < ${threshold}: Architecture complexity exceeds threshold. Run --classify=<file> on hotspots.`);
  }
  if (report.antiPatterns.length > 0) {
    for (const ap of report.antiPatterns.slice(0, 8)) {
      console.log(`  ⚠️  [${ap.type}] ${ap.node}: ${ap.detail}`);
    }
  }
}
