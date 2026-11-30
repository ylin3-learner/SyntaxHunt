/**
 * Polyglot Residual Comparator — Zero-dependency, zero-I/O cross-language
 * dependency conflict detection.
 *
 * All functions are deterministic pure functions: same inputs -> same outputs.
 * No fs, no child_process, no Date.now(), no Math.random().
 *
 * Compares normalized dependency key sets extracted from different language
 * manifests (package.json, requirements.txt, Cargo.toml, go.mod) and computes
 * a residual severity score used to gate cross-language changes.
 */

// --- Set algebra -----------------------------------------------------------

export function diffDependencySets(keysA = [], keysB = []) {
  const setA = new Set(keysA);
  const setB = new Set(keysB);
  const added = [...setB].filter(k => !setA.has(k));
  const removed = [...setA].filter(k => !setB.has(k));
  const common = [...setA].filter(k => setB.has(k));
  const union = new Set([...setA, ...setB]);
  const jaccard = union.size === 0 ? 1.0 : common.length / union.size;
  return { added, removed, common, jaccard };
}

// --- Version drift ---------------------------------------------------------

/**
 * Parse a dependency map like { name: version } from both sides and find
 * entries whose version strings differ.
 */
export function detectVersionDrift(depsA = {}, depsB = {}) {
  const drift = [];
  const allNames = new Set([...Object.keys(depsA), ...Object.keys(depsB)]);
  for (const name of allNames) {
    const a = depsA[name];
    const b = depsB[name];
    if (a !== undefined && b !== undefined && String(a) !== String(b)) {
      drift.push({ name, versionA: a, versionB: b });
    }
  }
  return drift;
}

// --- Residual scoring ------------------------------------------------------

/**
 * Compute a residual score in [0, 100] from dependency set differences and
 * version drift. Higher means more cross-language conflict surface.
 *
 * Weights:
 *   added/removed deps: 10 points each (capped at 40)
 *   version drift: 15 points each (capped at 45)
 *   jaccard similarity discount: reduces score when overlap is high
 */
export function computeResidualScore({ added = [], removed = [], drift = [], jaccard = 1.0 } = {}) {
  const changeScore = Math.min((added.length + removed.length) * 10, 40);
  const driftScore = Math.min(drift.length * 15, 45);
  const overlapDiscount = jaccard * 15; // up to 15 points off for high overlap
  let score = changeScore + driftScore - overlapDiscount;
  if (score < 0) score = 0;
  if (score > 100) score = 100;
  return Number(score.toFixed(2));
}

/**
 * Classify residual severity into low / medium / high bands.
 */
export function classifyResidualSeverity(score = 0) {
  if (score < 25) return 'low';
  if (score < 60) return 'medium';
  return 'high';
}

// --- Public composite ------------------------------------------------------

/**
 * Compare two language manifests' dependency maps end-to-end.
 *
 * @param {Record<string,string>} depsA - First manifest dependency map (name -> version)
 * @param {Record<string,string>} depsB - Second manifest dependency map
 * @returns {{added:string[], removed:string[], common:string[], jaccard:number, drift:{name,versionA,versionB}[], score:number, severity:string}}
 */
export function comparePolyglotDependencies(depsA = {}, depsB = {}) {
  const keysA = Object.keys(depsA);
  const keysB = Object.keys(depsB);
  const { added, removed, common, jaccard } = diffDependencySets(keysA, keysB);
  const drift = detectVersionDrift(depsA, depsB);
  const score = computeResidualScore({ added, removed, drift, jaccard });
  const severity = classifyResidualSeverity(score);
  return { added, removed, common, jaccard, drift, score, severity };
}