// Pure environment profile utilities — zero I/O, zero Date.now()
// All Date objects injected via `now` parameter (Domain Core invariant)
// Reuses existing `learnedWorkarounds` structure: { avoid, prefer, hits, lastSeen }

// Shallow merge: only add new keys from newWeights, never overwrite existing
// excludedDirs: array of substrings; any key containing these substrings is filtered out
export function shallowMergeBase(existing, newWeights, excludedDirs, now) {
  const result = { ...existing };
  for (const [key, value] of Object.entries(newWeights)) {
    if (excludedDirs.some(ex => key.includes(ex))) continue;
    if (!(key in existing)) {
      result[key] = value;
    }
  }
  return result;
}

// Filter noise directory weights by excluded directory name substrings
export function filterNoiseWeights(weights, excludedDirs) {
  const result = {};
  for (const [key, value] of Object.entries(weights)) {
    if (!excludedDirs.some(ex => key.includes(ex))) {
      result[key] = value;
    }
  }
  return result;
}

// Decay records by effective score = hits * decayFactor^age
// halfLifeDays: after this many days, score is halved
// maxCount: keep at most this many records (enforces JSON size bound)
// now: injected Date for determinism (caller passes new Date() or cached ISO string)
export function decayRecords(records, maxCount = 30, halfLifeDays = 30, now) {
  const referenceNow = now || new Date();
  const decayFactor = Math.pow(0.5, 1 / halfLifeDays);

  const scored = records.map(r => {
    const lastSeen = r.lastSeen ? new Date(r.lastSeen) : referenceNow;
    const ageDays = Math.max(0, (referenceNow.getTime() - lastSeen.getTime()) / (1000 * 60 * 60 * 24));
    const effectiveScore = (r.hits || 1) * Math.pow(decayFactor, ageDays);
    return { ...r, _effectiveScore: effectiveScore };
  });

  // Sort by effective score descending, then trim to maxCount
  scored.sort((a, b) => b._effectiveScore - a._effectiveScore);
  const trimmed = scored.slice(0, maxCount);
  // Strip internal _effectiveScore before returning
  return trimmed.map(({ _effectiveScore, ...rest }) => rest);
}