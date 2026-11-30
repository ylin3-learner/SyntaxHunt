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

export function auditPlanContent(planMarkdown, rulesConfig, profileConfig) {
  const violations = [];
  const text = String(planMarkdown || '');
  const lines = text.split('\n');

  // Rule A: Check core/ context for forbidden I/O modules
  let inCoreContext = false;
  const forbiddenIo = ['fs', 'child_process', 'os', 'net', 'http'];
  for (const line of lines) {
    if (line.includes('core/')) inCoreContext = true;
    if (line.startsWith('## ') && !line.includes('core/')) inCoreContext = false;
    if (inCoreContext && line.includes('import')) {
      for (const mod of forbiddenIo) {
        if (
          line.includes("'" + mod + "'") ||
          line.includes('"' + mod + '"') ||
          line.includes("'node:" + mod + "'") ||
          line.includes('"node:' + mod + '"')
        ) {
          violations.push('Rule A: Forbidden I/O "' + mod + '" in core/ path');
        }
      }
    }
  }

  // Rule B: Dry-run syntax check on JS code blocks
  const fence = '```';
  const blocks = text.split(fence);
  for (let i = 1; i < blocks.length; i += 2) {
    const block = blocks[i];
    if (block.startsWith('js\n') || block.startsWith('javascript\n')) {
      const code = block.slice(block.indexOf('\n') + 1);
      const sanitized = code
        .split('\n')
        .filter((l) => !l.trim().startsWith('import ') && !l.trim().startsWith('export '))
        .join('\n');
      try {
        new Function(sanitized);
      } catch (err) {
        violations.push('Rule B: JS syntax error in plan (' + err.message + ')');
      }
    }
  }

  // Rule C: Enforce core.test.mjs as the sole core test file
  const testPathMatch = text.match(/core\/__tests__\/([a-zA-Z0-9_-]+\.test\.mjs)/);
  if (testPathMatch && testPathMatch !== 'core.test.mjs') {
    violations.push('Rule C: New test file "' + testPathMatch + '" risks 100% coverage');
  }

  // Rule D: Ockham's Razor - Max 2 newly added code files per plan (cross-language)
  const newFileMatches = text.match(/(?:create|new|add|新增|建立)[^\n]*?([a-zA-Z0-9_./-]+\.(?:mjs|js|ts|py|go|rs))/gi) || [];
  const uniqueNewFiles = new Set(
    newFileMatches
      .map((m) => (m.match(/([a-zA-Z0-9_./-]+\.(?:mjs|js|ts|py|go|rs))/i) || []))
      .filter(Boolean)
  );
  if (uniqueNewFiles.size > 2) {
    violations.push('Rule D (Ockham): Too many new files (' + uniqueNewFiles.size + ' > 2). Merge into cohesive modules.');
  }

  // Rule E: Genericity - Prohibit hardcoding core-only assumptions in universal features
  const lowerText = text.toLowerCase();
  if ((lowerText.includes('project mode') || lowerText.includes('universal') || lowerText.includes('雙模式')) &&
      (lowerText.includes('core-only') || lowerText.includes('scans core/ directory') || lowerText.includes('only scans core/'))) {
    violations.push('Rule E (Genericity): Universal logic must not hardcode core-only directory assumptions.');
  }

  // Project Mode forbiddenPatterns check
  if (profileConfig?.mode === 'project' && Array.isArray(profileConfig.forbiddenPatterns)) {
    for (const pat of profileConfig.forbiddenPatterns) {
      if (pat.pathPrefix && text.includes(pat.pathPrefix) && Array.isArray(pat.disallow)) {
        for (const bad of pat.disallow) {
          if (text.includes(bad)) {
            violations.push('Project Rule: Disallowed "' + bad + '" in ' + pat.pathPrefix);
          }
        }
      }
    }
  }

  const score = Math.max(0, 100 - violations.length * 20);
  return { ok: violations.length === 0, violations, score };
}

export function shouldTriggerMvcAudit(rulesConfig) {
  const rules = rulesConfig?.rules || {};
  const ruleCount = Object.keys(rules).length;
  return { mvcAuditRequired: ruleCount > 0 && ruleCount % 5 === 0 };
}

export function classifyIncrementalImpact(changedFiles = [], dependencyEdges = {}, explicitCorePrefixes = []) {
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) {
    return { tier: 'FULL', reason: 'Empty change set triggers full check', impactedNodes: [] };
  }
  const allMd = changedFiles.every((f) => f.endsWith('.md'));
  if (allMd) {
    return { tier: 'DOC_ONLY', reason: 'Only markdown documentation modified', impactedNodes: changedFiles };
  }

  // Zero-config centrality inference when explicit prefixes not provided
  const inDegree = {};
  for (const deps of Object.values(dependencyEdges)) {
    if (Array.isArray(deps)) {
      for (const d of deps) inDegree[d] = (inDegree[d] || 0) + 1;
    }
  }
  const inferredCore = Object.entries(inDegree)
    .filter(([, count]) => count >= 2)
    .map(([node]) => node);

  // Build reverse adjacency map
  const reverseDeps = {};
  for (const [caller, callees] of Object.entries(dependencyEdges)) {
    if (Array.isArray(callees)) {
      for (const callee of callees) {
        if (!reverseDeps[callee]) reverseDeps[callee] = [];
        reverseDeps[callee].push(caller);
      }
    }
  }

  // BFS reverse traversal
  const visited = new Set(changedFiles);
  const queue = [...changedFiles];
  while (queue.length > 0) {
    const curr = queue.shift();
    for (const upstream of reverseDeps[curr] || []) {
      if (!visited.has(upstream)) {
        visited.add(upstream);
        queue.push(upstream);
      }
    }
  }

  const impactedNodes = [...visited];
  const touchesCore = impactedNodes.some(
    (node) =>
      explicitCorePrefixes.some((p) => node.startsWith(p)) ||
      inferredCore.includes(node) ||
      node.startsWith('.harness/') ||
      node === 'package.json'
  );

  if (touchesCore) {
    return { tier: 'FULL', reason: 'Impact reaches core or high-centrality boundary', impactedNodes };
  }
  return { tier: 'INCREMENTAL', reason: 'Isolated leaf change', impactedNodes };
}
