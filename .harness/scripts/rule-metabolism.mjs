#!/usr/bin/env node
// Rule Metabolism & Progressive Disclosure Indexer (Zero-Dependency)
import fs from 'node:fs';
import path from 'node:path';
import { syncAgentAdapters } from './sync-adapters.mjs';

function readJson(p, fallback) {
  if (!fs.existsSync(p)) return fallback;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return fallback; }
}

function writeJson(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

/**
 * 漸進式揭露（Progressive Disclosure）：掃描 .clinerules 萃取 L0 摘要、Token 成本與結構指標
 */
export function scanProgressiveRuleManifest(rootDir = process.cwd()) {
  const rulesDir = path.join(rootDir, '.clinerules');
  if (!fs.existsSync(rulesDir)) return [];

  const entries = [];
  function walk(dir, prefix = '') {
    for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const fullPath = path.join(dir, item.name);
      const relPath = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.isDirectory()) {
        walk(fullPath, relPath);
      } else if (item.name.endsWith('.md')) {
        const raw = fs.readFileSync(fullPath, 'utf8');
        const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const heading = lines.find(l => l.startsWith('#'))?.replace(/^#+\s*/, '') || item.name;
        const firstBullet = lines.find(l => l.startsWith('- ') || l.startsWith('* '))?.replace(/^[-*]\s*/, '') || '';
        const summary = firstBullet ? `${heading}: ${firstBullet}`.slice(0, 110) : heading.slice(0, 110);
        const tokenCost = Math.max(1, Math.ceil(Buffer.byteLength(raw, 'utf8') / 4));
        entries.push({
          ruleId: relPath,
          filePath: `.clinerules/${relPath}`,
          summary,
          tokenCost,
        });
      }
    }
  }
  walk(rulesDir);
  return entries;
}

/**
 * 同步更新 rule-scores.json 與 L0 漸進式索引狀態
 */
export function recordCommitMetabolism(rootDir = process.cwd(), { hadIntervention = false, touchedRules = null } = {}) {
  const stateDir = path.join(rootDir, '.harness', 'state');
  const cfg = readJson(path.join(stateDir, 'genome-config.json'), {});
  if (cfg?.ablationFlags?.useHalfLifeMetabolism === false) return null;

  const decayFactor = Number(cfg?.weights?.halfLifeDecayFactor) || 0.9;
  const decayInterval = Number(cfg?.weights?.decayIntervalCommits) || 10;

  const scoresPath = path.join(stateDir, 'rule-scores.json');
  const state = readJson(scoresPath, { commitCounter: 0, lastDecayAtCommit: 0, rules: {} });
  const manifest = scanProgressiveRuleManifest(rootDir);
  const activeIds = new Set(manifest.map(m => m.ruleId));

  // 移除已不存在的規則紀錄
  for (const existingId of Object.keys(state.rules)) {
    if (!activeIds.has(existingId)) delete state.rules[existingId];
  }

  state.commitCounter = (state.commitCounter || 0) + 1;
  const delta = hadIntervention ? -1.0 : 1.0;

  for (let i = 0; i < manifest.length; i++) {
    const item = manifest[i];
    const prev = state.rules[item.ruleId] || { score: 0, hits: 0, exposures: 0 };
    const isActive = !Array.isArray(touchedRules) || touchedRules.includes(item.ruleId);

    const nextExposures = prev.exposures + (isActive ? 1 : 0);
    const nextHits = prev.hits + (isActive && !hadIntervention ? 1 : 0);
    let nextScore = prev.score + (isActive ? delta : 0);

    // 每累積 N 次提交執行半衰期衰減
    if (state.commitCounter % decayInterval === 0) {
      nextScore = Number((nextScore * decayFactor).toFixed(4));
    }

    const decayedHitRate = nextExposures > 0 ? Number((nextHits / nextExposures).toFixed(4)) : 0.5;
    state.rules[item.ruleId] = {
      ruleId: item.ruleId,
      filePath: item.filePath,
      summary: item.summary,
      tokenCost: item.tokenCost,
      positionIndex: i,
      score: Number(nextScore.toFixed(4)),
      hits: nextHits,
      exposures: nextExposures,
      decayedHitRate,
    };
  }

  if (state.commitCounter % decayInterval === 0) {
    state.lastDecayAtCommit = state.commitCounter;
  }

  writeJson(scoresPath, state);
  try { syncAgentAdapters(rootDir); } catch (_) {}
  return state;
}

/**
 * 冷歸檔修剪（--prune）：將 score < pruneThresholdScore 的規則移入 archive-rules/ 並刷新頁表
 */
export function pruneColdRules(rootDir = process.cwd()) {
  const stateDir = path.join(rootDir, '.harness', 'state');
  const cfg = readJson(path.join(stateDir, 'genome-config.json'), {});
  const threshold = typeof cfg?.weights?.pruneThresholdScore === 'number' ? cfg.weights.pruneThresholdScore : -2.0;

  const scoresPath = path.join(stateDir, 'rule-scores.json');
  const state = readJson(scoresPath, { commitCounter: 0, lastDecayAtCommit: 0, rules: {} });
  const archiveDir = path.join(stateDir, 'archive-rules');
  fs.mkdirSync(archiveDir, { recursive: true });

  const pruned = [];
  for (const [ruleId, meta] of Object.entries(state.rules || {})) {
    if (typeof meta.score === 'number' && meta.score < threshold) {
      const srcPath = path.join(rootDir, '.clinerules', ruleId);
      const dstPath = path.join(archiveDir, ruleId.replace(/\//g, '__'));
      if (fs.existsSync(srcPath)) {
        fs.renameSync(srcPath, dstPath);
        pruned.push({ ruleId, score: meta.score, archivedTo: `.harness/state/archive-rules/${path.basename(dstPath)}` });
      }
      delete state.rules[ruleId];
    }
  }

  writeJson(scoresPath, state);
  syncAgentAdapters(rootDir);
  return pruned;
}

if (process.argv[1]?.endsWith('rule-metabolism.mjs')) {
  const root = process.cwd();
  if (process.argv.includes('--prune')) {
    const pruned = pruneColdRules(root);
    console.log(pruned.length > 0
      ? `[rule-metabolism] Archived ${pruned.length} cold rule(s): ${pruned.map(p => `${p.ruleId} (${p.score})`).join(', ')}`
      : '[rule-metabolism] No rules below prune threshold.');
  } else if (process.argv.includes('--index')) {
    const manifest = scanProgressiveRuleManifest(root);
    console.log(JSON.stringify(manifest, null, 2));
  } else {
    const hadIntervention = process.argv.includes('--intervention');
    const state = recordCommitMetabolism(root, { hadIntervention });
    console.log(`[rule-metabolism] Updated rule scores (commit #${state?.commitCounter || 0}).`);
  }
}
