// Pure Domain Topological Micro-Sprint Planner (Zero I/O)

function classifyLayerOrder(filePath) {
  const p = filePath.replace(/\\/g, '/');
  if (p.includes('CONTRACT') || p.includes('config')) return { rank: 0, layer: 'Contract & Config' };
  if (p.startsWith('core/domain/')) return { rank: 1, layer: 'Pure Domain Core' };
  if (p.startsWith('core/services/') || p.startsWith('core/adapters/')) return { rank: 2, layer: 'Domain Services & Adapters' };
  if (p.startsWith('core/application/')) return { rank: 3, layer: 'Application Facade' };
  if (p.startsWith('.harness/scripts/')) return { rank: 4, layer: 'CLI & Control Plane' };
  if (p.includes('__tests__/') || p.includes('.test.')) return { rank: 5, layer: 'Verification Tests' };
  return { rank: 3, layer: 'Feature Module' };
}

/**
 * 依據依賴拓撲與架構分層，智能決定執行順序並切分為漸進式 Micro-Sprints
 */
export function planTopologicalMicroSprints(targetFiles = [], forwardDeps = {}, { maxFilesPerBatch = 2 } = {}) {
  const uniqueFiles = [...new Set(targetFiles.map(f => f.replace(/\\/g, '/')).filter(Boolean))];
  if (uniqueFiles.length === 0) return { totalSprints: 0, sprints: [] };

  const targetSet = new Set(uniqueFiles);
  const inDegree = new Map();
  const dependents = new Map();

  for (const f of uniqueFiles) {
    inDegree.set(f, 0);
    dependents.set(f, []);
  }

  for (const f of uniqueFiles) {
    const deps = (forwardDeps[f] || []).map(d => d.replace(/\\/g, '/').replace(/^#core\//, 'core/'));
    for (const dep of deps) {
      if (targetSet.has(dep) && dep !== f) {
        inDegree.set(f, inDegree.get(f) + 1);
        dependents.get(dep).push(f);
      }
    }
  }

  // Kahn's Topological Sort + Architectural Layer Tie-Breaking (Domain -> Service -> CLI -> Test)
  const ordered = [];
  const queue = uniqueFiles
    .filter(f => inDegree.get(f) === 0)
    .sort((a, b) => classifyLayerOrder(a).rank - classifyLayerOrder(b).rank || a.localeCompare(b));

  while (queue.length > 0) {
    const curr = queue.shift();
    ordered.push(curr);
    for (const next of dependents.get(curr) || []) {
      inDegree.set(next, inDegree.get(next) - 1);
      if (inDegree.get(next) === 0) {
        queue.push(next);
        queue.sort((a, b) => classifyLayerOrder(a).rank - classifyLayerOrder(b).rank || a.localeCompare(b));
      }
    }
  }

  // 若存在環狀依賴，依架構層級補齊剩餘節點
  for (const f of uniqueFiles) {
    if (!ordered.includes(f)) ordered.push(f);
  }

  // 切分為漸進式 Micro-Sprints（每批不超過 maxFilesPerBatch 個檔案）
  const sprints = [];
  const batchSize = Math.max(1, Number(maxFilesPerBatch) || 2);
  for (let i = 0; i < ordered.length; i += batchSize) {
    const slice = ordered.slice(i, i + batchSize);
    const primaryLayer = classifyLayerOrder(slice.at(0)).layer;
    const sprintIdx = sprints.length + 1;
    sprints.push({
      sprintId: `Micro-Sprint-${sprintIdx}`,
      focusLayer: primaryLayer,
      files: slice,
      progressiveDisclosureRule: 'Read <= 60 lines per command; write via atomic heredoc; verify DoD before next sprint.',
      dodCommand: slice.some(f => f.includes('test'))
        ? `node --test ${slice.filter(f => f.includes('test')).join(' ')}`
        : 'npm test && npm run verify',
    });
  }

  return {
    totalFiles: ordered.length,
    totalSprints: sprints.length,
    executionOrder: ordered,
    sprints,
  };
}
