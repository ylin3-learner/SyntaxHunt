// Pure Domain Objective Function F(H) — Zero I/O, Zero External Dependencies

/**
 * 計算工作集虛擬記憶頁表資訊熵 Ω_page(H)
 * 使用 Inverse Propensity Scoring (IPS) 位置偏差校正：1 / log2(index + 2)
 */
export function calcWorkingSetEntropy(rulesMetrics = [], budget = 4096) {
  if (!Array.isArray(rulesMetrics) || rulesMetrics.length === 0) return 0;
  const safeBudget = Math.max(1, Number(budget) || 4096);

  let weightedWaste = 0;
  for (let i = 0; i < rulesMetrics.length; i++) {
    const rule = rulesMetrics[i] || {};
    const tokenCost = Math.max(0, Number(rule.tokenCost) || 0);
    const decayedHitRate = Math.min(1, Math.max(0, Number(rule.decayedHitRate) || 0));
    const positionIndex = typeof rule.positionIndex === 'number' ? rule.positionIndex : i;

    const ipsWeight = 1 / Math.log2(positionIndex + 2);
    weightedWaste += (tokenCost / ipsWeight) * (1 - decayedHitRate);
  }

  return Number((weightedWaste / safeBudget).toFixed(6));
}

/**
 * 計算演化適應度函數 F(H)
 * F(H) = Align - λ * PageEntropy, s.t. J(G_after) >= J(G_before) && D(v_H) === KEEP_SIMPLE
 */
export function evaluateGenome({
  alignScore = 0,
  pageEntropy = 0,
  jgBefore = 0,
  jgAfter = 0,
  dvVerdict = 'KEEP_SIMPLE',
  keepSimpleToken = 'KEEP_SIMPLE',
  ablationFlags = {},
  lambda = 0.15,
}) {
  const flags = {
    useReflexiveJgGuard: true,
    useHalfLifeMetabolism: true,
    ...ablationFlags,
  };

  if (flags.useReflexiveJgGuard === true) {
    if (dvVerdict !== keepSimpleToken || Number(jgAfter) < Number(jgBefore)) {
      return -Infinity;
    }
  }

  const baseAlign = Number(alignScore) || 0;
  if (flags.useHalfLifeMetabolism === true) {
    const penalty = (Number(lambda) || 0.15) * (Number(pageEntropy) || 0);
    return Number((baseAlign - penalty).toFixed(6));
  }

  return Number(baseAlign.toFixed(6));
}

/**
 * 比較候選基因與基線基因得分（含安全邊際 epsilon）
 */
export function compareGenomes(candidateScore, baselineScore, epsilon = 0.005) {
  if (candidateScore === -Infinity) {
    return { accepted: false, delta: -Infinity };
  }
  const base = Number.isFinite(baselineScore) ? baselineScore : 0;
  const delta = Number((candidateScore - base).toFixed(6));
  return {
    accepted: candidateScore > base + epsilon,
    delta,
  };
}
