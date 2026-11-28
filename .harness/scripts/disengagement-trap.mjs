#!/usr/bin/env node
// Counterfactual Intervention Collector — Captures AI WIP attempt vs Human Golden Commit
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function gitExec(args, rootDir) {
  try {
    return execFileSync('git', args, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    }).trim();
  } catch (_) {
    return '';
  }
}

function readLatestWipSnapshot(rootDir) {
  const logPath = path.join(rootDir, '.cartographer', 'backups', 'wip-snapshots.log');
  if (!fs.existsSync(logPath)) return null;
  const lines = fs.readFileSync(logPath, 'utf8').split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return null;
  const lastLine = lines.at(-1);
  const parts = lastLine.split('|').map(s => s.trim());
  const sha = parts.at(-1);
  if (!sha || !/^[0-9a-f]{7,40}$/i.test(sha)) return null;
  return { timestamp: parts[0] || '', label: parts[1] || 'auto', sha };
}

function enforceSlidingWindow(capsulesDir, maxKeep = 15) {
  if (!fs.existsSync(capsulesDir)) return;
  const files = fs.readdirSync(capsulesDir)
    .filter(f => f.startsWith('cap-') && f.endsWith('.json'))
    .sort();
  while (files.length > maxKeep) {
    const oldest = files.shift();
    if (oldest) fs.rmSync(path.join(capsulesDir, oldest), { force: true });
  }
}

export function captureIntervention(rootDir = process.cwd(), commitMeta = {}) {
  try {
    const configPath = path.join(rootDir, '.harness', 'state', 'genome-config.json');
    if (fs.existsSync(configPath)) {
      const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (cfg?.ablationFlags?.useDisengagementReplay === false) return null;
    }

    const headHash = gitExec(['rev-parse', 'HEAD'], rootDir);
    const parentHash = gitExec(['rev-parse', 'HEAD~1'], rootDir);
    if (!headHash || !parentHash) return null;

    const humanFilesRaw = gitExec(['diff', '--name-only', 'HEAD~1', 'HEAD'], rootDir);
    const humanFiles = humanFilesRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (humanFiles.length === 0) return null;

    const wip = readLatestWipSnapshot(rootDir);
    if (!wip) return null;

    const wipParent = gitExec(['rev-parse', `${wip.sha}^`], rootDir) || parentHash;
    const aiFilesRaw = gitExec(['diff', '--name-only', wipParent, wip.sha], rootDir);
    const aiFiles = aiFilesRaw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);

    const overlapFiles = humanFiles.filter(f => aiFiles.includes(f));
    const isFixCommit = commitMeta.type === 'fix';
    if (overlapFiles.length === 0 && !isFixCommit) return null;

    const targetFiles = overlapFiles.length > 0 ? overlapFiles : humanFiles;
    const aiAttemptDiff = gitExec(['diff', wipParent, wip.sha, '--', ...targetFiles], rootDir);
    const humanGoldenDiff = gitExec(['diff', 'HEAD~1', 'HEAD', '--', ...targetFiles], rootDir);

    if (!isFixCommit && (!aiAttemptDiff || aiAttemptDiff === humanGoldenDiff)) return null;

    const rulesDir = path.join(rootDir, '.clinerules');
    const activeRules = fs.existsSync(rulesDir)
      ? fs.readdirSync(rulesDir).filter(f => f.endsWith('.md')).sort()
      : [];

    const shortHash = headHash.slice(0, 7);
    const ts = Date.now();
    const capsuleId = `cap-${ts}-${shortHash}`;
    const capsule = {
      capsuleId,
      createdAt: new Date(ts).toISOString(),
      baseTreeHash: parentHash,
      wipSnapshotSha: wip.sha,
      targetFiles,
      aiAttemptDiff: aiAttemptDiff.slice(0, 12000),
      humanGoldenDiff: humanGoldenDiff.slice(0, 12000),
      activeRules,
      commitType: commitMeta.type || 'unknown',
    };

    const capsulesDir = path.join(rootDir, '.harness', 'state', 'capsules');
    fs.mkdirSync(capsulesDir, { recursive: true });
    fs.writeFileSync(path.join(capsulesDir, `${capsuleId}.json`), JSON.stringify(capsule, null, 2) + '\n', 'utf8');
    enforceSlidingWindow(capsulesDir, 15);
    return capsule;
  } catch (_) {
    return null;
  }
}

if ((process.argv[1] || '').endsWith('disengagement-trap.mjs')) {
  const cap = captureIntervention(process.cwd(), { type: process.argv[2] || 'manual' });
  console.log(cap ? `[disengagement-trap] Captured capsule: ${cap.capsuleId}` : '[disengagement-trap] No intervention detected.');
}
