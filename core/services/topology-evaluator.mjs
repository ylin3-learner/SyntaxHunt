/**
 * Topology Evaluator — Two-Level Hierarchical Superpixels,
 * Git-Churn Weighted Degree Gradients, Taste Objective J(G),
 * and Rule-of-Three Design Pattern Classifier D(v).
 * @module core/services/topology-evaluator
 */

function parseHierarchy(rawCluster = '') {
  const clean = String(rawCluster || '').trim();
  if (!clean) return { macro: 'Unassigned', micro: 'Unassigned', full: 'Unassigned' };
  const parts = clean.split('/').map(s => s.trim()).filter(Boolean);
  if (parts.length === 1) return { macro: parts.at(0), micro: parts.at(0), full: parts.at(0) };
  return { macro: parts.at(0), micro: parts.at(1), full: `${parts.at(0)}/${parts.at(1)}` };
}

/**
 * Two-stage Google-Maps-style zoom & weighted gradient focal node selector.
 * W_final = W_topo * (1 + alpha * ln(1 + churn))
 */
export function rankClusterGradientNodes(
  forward,
  clusterMap = {},
  { targetCluster = '', churnMap = {}, alpha = 0.35 } = {}
) {
  const inDegree = new Map();
  const crossMacroIn = new Map();
  const crossMicroIn = new Map();

  for (const id of forward.keys()) {
    inDegree.set(id, 0);
    crossMacroIn.set(id, 0);
    crossMicroIn.set(id, 0);
  }

  for (const [src, deps] of forward.entries()) {
    const srcH = parseHierarchy(clusterMap[src] || inferFallbackCluster(src));
    for (const dst of deps) {
      if (!inDegree.has(dst)) {
        inDegree.set(dst, 0);
        crossMacroIn.set(dst, 0);
        crossMicroIn.set(dst, 0);
      }
      inDegree.set(dst, inDegree.get(dst) + 1);
      const dstH = parseHierarchy(clusterMap[dst] || inferFallbackCluster(dst));
      if (srcH.macro !== dstH.macro) crossMacroIn.set(dst, crossMacroIn.get(dst) + 1);
      if (srcH.full !== dstH.full) crossMicroIn.set(dst, crossMicroIn.get(dst) + 1);
    }
  }

  const targetH = targetCluster ? parseHierarchy(targetCluster) : null;
  const isMacroOnlyZoom = targetCluster && !targetCluster.includes('/');

  const ranked = [];
  for (const [id, deps] of forward.entries()) {
    const h = parseHierarchy(clusterMap[id] || inferFallbackCluster(id));
    if (targetH) {
      if (isMacroOnlyZoom && h.macro !== targetH.macro) continue;
      if (!isMacroOnlyZoom && h.full !== targetH.full) continue;
    }

    const degIn = inDegree.get(id) || 0;
    const degOut = deps.length;
    const cMacroIn = crossMacroIn.get(id) || 0;
    const cMicroIn = crossMicroIn.get(id) || 0;
    const churn = Number(churnMap[id] || 0);

    const wTopo = degIn * 2.0 + cMacroIn * 1.5 + cMicroIn * 0.75 + degOut * 1.0;
    const churnMultiplier = 1 + alpha * Math.log(1 + Math.max(0, churn));
    const gradientWeight = Number((wTopo * churnMultiplier).toFixed(2));

    ranked.push({
      id,
      macroCluster: h.macro,
      microCluster: h.micro,
      cluster: h.full,
      degIn,
      degOut,
      churn,
      wTopo: Number(wTopo.toFixed(2)),
      gradientWeight,
    });
  }

  return ranked.sort((a, b) => b.gradientWeight - a.gradientWeight || a.id.localeCompare(b.id));
}

/**
 * Rule-of-Three & Change-Encapsulation Design Pattern Classifier D(v).
 */
export function classifyPatternNeed({
  nodeId,
  branchCount = 0,
  churn = 0,
  degIn = 0,
  crossClusterOut = 0,
  touchesExternalSdk = false,
}) {
  const churnScore = Math.min(40, Math.log(1 + Math.max(0, churn)) * 14);
  const ruleOfThreeScore = branchCount >= 3 ? Math.min(40, 25 + (branchCount - 3) * 5) : branchCount * 5;
  const couplingScore = Math.min(30, crossClusterOut * 8 + (degIn >= 3 ? 10 : 0));
  const overEngineeringPenalty = churn <= 1 && branchCount < 3 && crossClusterOut <= 1 ? 25 : 0;

  const score = Math.max(0, Math.min(100, Math.round(churnScore + ruleOfThreeScore + couplingScore - overEngineeringPenalty)));

  if (score < 40 || (branchCount < 3 && crossClusterOut < 3 && !touchesExternalSdk)) {
    return {
      nodeId,
      score,
      decision: 'KEEP_SIMPLE',
      recommendedPattern: 'NONE (Avoid Over-Engineering / Rule of Three)',
      rationale: `Low variance (churn=${churn}, branches=${branchCount}); keep direct procedural/pure functions.`,
    };
  }

  let recommendedPattern = 'Facade / Mediator';
  if (touchesExternalSdk) {
    recommendedPattern = 'Adapter / Anti-Corruption Layer (ACL)';
  } else if (branchCount >= 3 && churn >= 2) {
    recommendedPattern = 'Strategy / Factory (Encapsulate Branch Variance)';
  } else if (crossClusterOut >= 3 || degIn >= 4) {
    recommendedPattern = 'Facade / Observer (Decouple Cross-Cluster Mesh)';
  }

  return {
    nodeId,
    score,
    decision: score >= 75 ? 'REFACTOR_REQUIRED' : 'SUGGEST_PATTERN',
    recommendedPattern,
    rationale: `High variance/coupling detected (churn=${churn}, branches=${branchCount}, crossOut=${crossClusterOut}).`,
  };
}

/**
 * Evaluate two-level macro/micro architectural taste J(G) in.
 */
export function evaluateArchitecturalTaste(forward, clusterMap = {}, { churnMap = {}, threshold = 55 } = {}, cycles = []) {
  const nodes = [...forward.keys()];
  const totalNodes = nodes.length;
  if (totalNodes === 0) {
    return {
      score: 100,
      verdict: 'GOOD_TASTE',
      belowThreshold: false,
      threshold,
      macroSummary: {},
      metrics: { totalNodes: 0, totalEdges: 0, modularity: 1, motifRatio: 1, cyclePenalty: 0, sprawlPenalty: 0 },
      antiPatterns: [],
    };
  }

  let totalEdges = 0;
  let intraMicroEdges = 0;
  let intraMacroEdges = 0;
  let crossMacroEdges = 0;
  let facadeHits = 0;
  let sprawlNodes = 0;
  const antiPatterns = [];
  const macroSummary = {};

  const inDeg = new Map(nodes.map(n => [n, 0]));
  for (const [, deps] of forward.entries()) {
    for (const d of deps) inDeg.set(d, (inDeg.get(d) || 0) + 1);
  }

  for (const [src, deps] of forward.entries()) {
    const hSrc = parseHierarchy(clusterMap[src] || inferFallbackCluster(src));
    macroSummary[hSrc.macro] = macroSummary[hSrc.macro] || { nodes: 0, subClusters: new Set() };
    macroSummary[hSrc.macro].nodes++;
    macroSummary[hSrc.macro].subClusters.add(hSrc.micro);

    const targetMacros = new Set();
    for (const dst of deps) {
      totalEdges++;
      const hDst = parseHierarchy(clusterMap[dst] || inferFallbackCluster(dst));
      if (hSrc.full === hDst.full) intraMicroEdges++;
      if (hSrc.macro === hDst.macro) {
        intraMacroEdges++;
      } else {
        crossMacroEdges++;
        targetMacros.add(hDst.macro);
      }
    }

    if ((inDeg.get(src) || 0) >= 3 && deps.length <= 3) facadeHits++;
    if (targetMacros.size >= 3) {
      sprawlNodes++;
      const churn = churnMap[src] || 0;
      antiPatterns.push({
        type: 'CROSS_CLUSTER_SPRAWL',
        node: src,
        detail: `Imports ${targetMacros.size} macro layers directly (churn=${churn}) -> Consider Facade/ACL`,
      });
    }
  }

  const modularity = totalEdges === 0 ? 1 : (0.6 * intraMicroEdges + 0.4 * intraMacroEdges) / totalEdges;
  const motifRatio = Math.min(1, (facadeHits + Math.max(1, totalNodes * 0.1)) / Math.max(1, totalNodes * 0.25));
  const cyclePenalty = Math.min(1, cycles.length / Math.max(1, totalNodes * 0.1));
  const sprawlPenalty = totalEdges === 0 ? 0 : Math.min(1, (sprawlNodes * 2 + crossMacroEdges * 0.25) / totalEdges);

  const raw = 100 * (0.45 * modularity + 0.35 * motifRatio - 0.5 * cyclePenalty - 0.35 * sprawlPenalty + 0.2);
  const score = Math.max(0, Math.min(100, Math.round(raw)));

  const serializedMacro = {};
  for (const [k, v] of Object.entries(macroSummary)) {
    serializedMacro[k] = { nodes: v.nodes, subClusters: [...v.subClusters] };
  }

  return {
    score,
    verdict: score >= 75 ? 'GOOD_TASTE' : score >= threshold ? 'ACCEPTABLE_TASTE' : 'BAD_TASTE',
    belowThreshold: score < threshold,
    threshold,
    macroSummary: serializedMacro,
    metrics: {
      totalNodes,
      totalEdges,
      modularity: Number(modularity.toFixed(3)),
      motifRatio: Number(motifRatio.toFixed(3)),
      cyclePenalty: Number(cyclePenalty.toFixed(3)),
      sprawlPenalty: Number(sprawlPenalty.toFixed(3)),
    },
    antiPatterns,
  };
}

function inferFallbackCluster(filePath) {
  const parts = filePath.replace(/\\/g, '/').split('/');
  if (parts.length >= 3) return `${parts.at(0)}/${parts.at(1)}`;
  if (parts.length === 2) return `${parts.at(0)}/${parts.at(0)}`;
  return 'Root/Entry';
}
