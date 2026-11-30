#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { shouldTriggerMvcAudit } from '../../core/domain/pure-functions.mjs';

const ROOT = process.cwd();
const isResolve = process.argv.includes('--resolve');
const traceFile = path.join(ROOT, '.cartographer', 'traces', 'latest.jsonl');
const rulesFile = path.join(ROOT, '.harness', 'state', 'RULES.json');
const retroFile = path.join(ROOT, '.harness', 'state', 'RETRO.jsonl');
const progressFile = path.join(ROOT, '.harness', 'state', 'PROGRESS.md');
const immunityStampFile = path.join(ROOT, '.harness', 'state', '.friction-immunity.json');

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 16);
}

function getLatestFailureSpan() {
  if (!fs.existsSync(traceFile)) return null;
  const lines = fs.readFileSync(traceFile, 'utf8').trim().split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 15); i--) {
    try {
      const span = JSON.parse(lines[i]);
      if (span && Number(span.exitCode) !== 0 && span.tool !== 'verify') {
        return span;
      }
    } catch (_) {}
  }
  return null;
}

function getCurrentImmuneState() {
  const rulesRaw = fs.existsSync(rulesFile) ? fs.readFileSync(rulesFile, 'utf8') : '{}';
  const retroRaw = fs.existsSync(retroFile) ? fs.readFileSync(retroFile, 'utf8') : '';
  const progressRaw = fs.existsSync(progressFile) ? fs.readFileSync(progressFile, 'utf8') : '';
  const rulesObj = JSON.parse(rulesRaw);
  const retroLines = retroRaw.trim().split(/\r?\n/).filter(Boolean);
  return {
    rulesObj,
    rulesHash: sha256(rulesRaw),
    retroCount: retroLines.length,
    retroHash: sha256(retroRaw),
    progressHash: sha256(progressRaw)
  };
}

const failureSpan = getLatestFailureSpan();
const immune = getCurrentImmuneState();
const failureFingerprint = failureSpan
  ? sha256(`${failureSpan.tool}|${failureSpan.target}|${failureSpan.error || failureSpan.exitCode}`)
  : 'CLEAN_BASELINE';

if (isResolve) {
  const stamp = {
    resolvedFailureFingerprint: failureFingerprint,
    rulesHash: immune.rulesHash,
    retroHash: immune.retroHash,
    progressHash: immune.progressHash,
    retroCount: immune.retroCount,
    checklistVerified: [
      '[x] Inspected .harness/state/RULES.json & PROGRESS.md (15-item sliding cap)',
      '[x] Distilled root cause & prevention invariant via retro / learn-gotcha'
    ],
    resolvedAt: new Date().toISOString()
  };
  fs.writeFileSync(immunityStampFile, JSON.stringify(stamp, null, 2) + '\n', 'utf8');
  const mvc = shouldTriggerMvcAudit(immune.rulesObj);
  console.log(`🧬 [Friction Immunity] Immunized & bound (Fingerprint: ${failureFingerprint} | Rules: ${immune.rulesHash} | Progress: ${immune.progressHash})`);
  if (mvc.mvcAuditRequired) {
    console.log(`🏛️ [MVC Occam Alert] Rules count (${Object.keys(immune.rulesObj.rules || {}).length}) hit multiple of 5 — run MVC consolidation audit!`);
  }
  process.exit(0);
}

if (failureSpan) {
  let saved = null;
  if (fs.existsSync(immunityStampFile)) {
    try { saved = JSON.parse(fs.readFileSync(immunityStampFile, 'utf8')); } catch (_) {}
  }

  const isResolved =
    saved &&
    saved.resolvedFailureFingerprint === failureFingerprint &&
    (saved.rulesHash === immune.rulesHash || saved.retroHash === immune.retroHash || saved.progressHash === immune.progressHash);

  if (!isResolved) {
    console.error([
      `🔒 [Cryptographic Friction Lock] 偵測到未消化的環境/執行摩擦事件！`,
      `   ⚠️ 失敗現場：Tool="${failureSpan.tool}" | Target="${failureSpan.target}" | Exit=${failureSpan.exitCode}`,
      `   👉 1. 請先閱讀現有免疫庫參照：.harness/state/RULES.json 與 .harness/state/PROGRESS.md（確認不重複造輪）`,
      `   👉 2. 執行結構化覆盤蒸餾經驗：npm run harness:retro -- --goal="..." --friction="..." --prevention="..."`,
      `   👉 3. 或執行 learn-gotcha 寫入活性避坑清單（系統將自動簽發密碼學免疫憑證解鎖）`
    ].join('\n'));
    process.exit(1);
  }
}

console.log(`🧬 [Friction Immunity] Clean & immunized (Rules: ${Object.keys(immune.rulesObj.rules || {}).length}, Hash: ${immune.rulesHash}).`);
