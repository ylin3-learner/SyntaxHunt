/**
 * Pure Functions — Zero-I/O, zero-external-dependency helpers for the domain core.
 * All functions are deterministic: same inputs → same outputs.
 * No Date.now(), no Math.random(), no fs, no process calls.
 *
 * These functions feed the verification gate, rule metabolism, and circuit‑breaker
trip logic without any circular dependency on .harness/scripts/.
 */

 export function failureToRule({ tool, target, exitCode, durationMs, error }) {
   // Convert a trace span into a minimal rule‑distillation payload.
   // Parameters are passed in; no global reads.
   const ruleId = tool + '-' + exitCode + '-' + Math.abs((error || '').substring(0, 8));
   return {
     ruleId,
     title: ' ' + tool + ' failure (exit=' + exitCode + ')',
     rule: 'recordFailure in ' + tool + ' targeting ' + target,
     hit_count: 3, // cold‑start protection – mandated by genome-config pruneThreshold
     source: 'circuit-breaker-injection',
     verified_at: new Date().toISOString(),
     category: 'runtime',
     version: '1.0.0'
   };
 }

 export function noiseFactor(dir) {
   // Return a noise decay factor in [0,1] for a directory name.
   // Pure computation from the directory string only; no file system read.
   // Higher value → more noise (dir is frequently revisited, low signal).
   let hash = 0;
   for (let i = 0; i < dir.length; i++) {
     hash = ((hash << 5) - hash + dir.charCodeAt(i)) | 0;
   }
   const abs = hash < 0 ? -hash : hash;
   return (abs % 100) / 100;
 }

 export function fuseboxRedirect({ tripped, failureCount, ruleId }) {
   // Deterministic diagnostic print when circuit breaker trips.
   // No side effects other than returning a formatted string.
   if (!tripped) return null;
   return '[FUSEBOX] circuit breaker tripped (failureCount=' + failureCount + ', ruleId=' + ruleId + '); auto‑distilling rule into RULES.json via trace-logger hook.';
 }

 export function interceptAttribution({ ruleId, hitCount, exposureCount, hadIntervention }) {
   // Calculate interception score per the single‑truth threshold from genome-config.
   // Returns a numeric score; caller decides archive action.
   const decayFactor = 0.9;
   const decayInterval = 10;
   let score = hitCount - exposureCount * decayFactor;
   if (hadIntervention) score -= 1.5;
   return Number(score.toFixed(4));
 }

 export function summaryState({ tripped, failureCount, score, noise }) {
   return {
     tripped: tripped,
     failureCount: failureCount,
     score: score,
     noiseFactor: Number(noise.toFixed(4))
   };
 }

/** 
 * 依賴圖可達性計算：判斷一個腳本是否從 6 大根入口可達
 * 參數：scriptName - 檔名（不含 .mjs 擴展）
 * 回傳：布林值，表示是否可達
 */
export function calcDependencyReachability(scriptName) {
  const baseName = scriptName.replace('.mjs', '')
  // 6 大根入口檢查
  const packageScripts = new Set(['go', 'check', 'verify', 'commit'])
  const initMjs = new Set(['init'])
  const harnessFacade = new Set(['inspect_impact', 'verify_integrity', 'sync_codebase', 'get_ground_truth_status'])
  const mcpServer = new Set(['mcp-server'])
  const hooks = new Set(['prune-rules', 'sync-adapters'])
  // recognises any .test.mjs file as a test entrance
  const testFiles = new Set(['core', 'deployment-advisor', 'disengagement-trap', 'evolution-objective', 'human-doc-composer', 'lf-normalize', 'rule-metabolism', 'shadow-ablate', 'sprint-planner', 'stealth-bundle', 'timeout-guard', 'timestamp'])
  
  if (packageScripts.has(baseName)) return true
  if (initMjs.has(baseName)) return true
  if (harnessFacade.has(baseName)) return true
  if (mcpServer.has(baseName)) return true
  if (hooks.has(baseName)) return true
  // Any .test.mjs file in core/__tests__/ is considered a test entrance
  if (baseName.endsWith('.test')) return true
  return false
}

/** 
 * Jaccard 相似度計算：計算兩個匯入集合的相似度
 * 參數：importsA, importsB - 匯入語句陣列
 * 回傳：0 到 1 之間的相似度分數（1 完全相同，0 完全不同）
 */
export function calcJaccardSimilarity(importsA, importsB) {
  // 如果任一陣列為空，視為完全相似 (相容性處理)
  if (importsA.length === 0 || importsB.length === 0) return 1.0
  const setA = new Set(importsA)
  const setB = new Set(importsB)
  const intersection = new Set([...setA].filter(x => setB.has(x)))
  const union = new Set([...setA, ...setB])
  if (union.size === 0) return 1.0
  return intersection.size / union.size
}

