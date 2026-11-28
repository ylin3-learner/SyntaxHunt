#!/usr/bin/env node
// Deterministic Rule Pruning & Signal-to-Noise Auditor (Zero-Dependency)
// Graduates verbose prompt rules already enforced by physical scripts/hooks into a 1-line index.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const GRADUATION_RULES = [
  {
    id: 'destructive-git-guard',
    scriptPath: '.harness/bin/git',
    headingPattern: /Destructive Git|git reset/i,
    bulletPattern: /git reset --hard|checkout -- \./i,
    compactSummary: 'Destructive `git reset --hard` / `checkout -- .` are physically blocked by `.harness/bin/git` (auto-WIP snapshots active).',
  },
  {
    id: 'timeout-safe-commit',
    scriptPath: '.harness/scripts/safe-commit.mjs',
    headingPattern: /Timeout-Safe Commit|Safe Commit/i,
    bulletPattern: /git commit -F -|30000ms|os\.tmpdir\(\)/i,
    compactSummary: 'Always commit via `npm run commit` (`os.tmpdir()` assembled; `commit-msg` enforces 5-section format & `fix` gotcha persistence).',
  },
  {
    id: 'autonomous-commit-pipeline',
    scriptPath: '.harness/scripts/gather-commit-context.mjs',
    headingPattern: /Autonomous Git Commit|Commit & Push Pipeline/i,
    bulletPattern: /NEVER ask the user to provide Type|gather-commit-context/i,
    compactSummary: 'Before committing, run `npm run commit:context` to auto-extract scope, test metrics, and diff (never ask the user for commit fields).',
  },
  {
    id: 'bugfix-gotcha-capture',
    scriptPath: '.harness/scripts/learn-gotcha.mjs',
    headingPattern: /Automated Bug-Fix Lesson|Gotcha Capture/i,
    bulletPattern: /--gotcha-rule=|learn-gotcha\.mjs/i,
    compactSummary: 'Bug-fix commits (`--type=fix`) require `--gotcha-rule="..."` (auto-archived at 15-item cap in `.harness/state/PROGRESS.md`).',
  },
  {
    id: 'mcp-stringified-args',
    scriptPath: '.harness/scripts/mcp-server.mjs',
    headingPattern: /MCP Tool Invocation/i,
    bulletPattern: /use_mcp_tool.*string|expected string, received object/i,
    compactSummary: 'Serialize `use_mcp_tool` `arguments` as a JSON string (e.g., `"{}"`), or fall back directly to CLI scripts.',
  },
  {
    id: 'bilingual-readme-sync',
    scriptPath: '.harness/scripts/sync-docs.mjs',
    headingPattern: /Bilingual README Auto-Sync/i,
    bulletPattern: /docSyncTriggered|HARNESS:AUTO-CAPABILITIES/i,
    compactSummary: 'Bilingual README capability tables auto-sync via `npm run sync-docs` during `feat`/`perf` commits.',
  },
];

function estimateTokens(text) {
  return Math.ceil(String(text || '').length / 3.5);
}

function auditAndPrune(rootDir, apply = false) {
  const rulesDir = path.join(rootDir, '.clinerules');
  if (!fs.existsSync(rulesDir)) {
    console.log('[prune-rules] No .clinerules directory found.');
    return;
  }

  const activeRules = GRADUATION_RULES.filter(r => fs.existsSync(path.join(rootDir, r.scriptPath)));
  const mdFiles = fs.readdirSync(rulesDir).filter(f => f.endsWith('.md')).sort();

  let totalLinesBefore = 0;
  let totalTokensBefore = 0;
  let graduatedSections = 0;
  let duplicateBullets = 0;
  const seenBullets = new Set();
  const findings = [];

  const targetFile = path.join(rulesDir, '01-system-constraints.md');

  for (const file of mdFiles) {
    const fullPath = path.join(rulesDir, file);
    const raw = fs.readFileSync(fullPath, 'utf8').replace(/\r?\n/g, '\n');
    const lines = raw.split('\n');
    totalLinesBefore += lines.length;
    totalTokensBefore += estimateTokens(raw);

    // Split into ## sections
    const sections = [];
    let current = { heading: '', lines: [] };
    for (const line of lines) {
      if (line.startsWith('## ')) {
        sections.push(current);
        current = { heading: line, lines: [] };
      } else {
        current.lines.push(line);
      }
    }
    sections.push(current);

    const keptSections = [];
    const graduatedSummaries = [];

    for (const sec of sections) {
      if (!sec.heading) {
        keptSections.push(sec);
        continue;
      }

      if (sec.heading.includes('Graduated Physical Guardrails')) {
        continue; // Will be rebuilt cleanly
      }

      const matchedRule = activeRules.find(r => r.headingPattern.test(sec.heading));
      if (matchedRule) {
        graduatedSections++;
        graduatedSummaries.push(`- ${matchedRule.compactSummary}`);
        findings.push(`[Graduated Section] ${file} -> "${sec.heading}" (enforced by ${matchedRule.scriptPath})`);
        continue;
      }

      // Deduplicate exact bullet lines across .clinerules
      const cleanedLines = [];
      for (const l of sec.lines) {
        const trimmed = l.trim();
        if (trimmed.startsWith('- ') && trimmed.length > 25) {
          const normKey = trimmed.toLowerCase().replace(/[`*_]/g, '');
          if (seenBullets.has(normKey)) {
            duplicateBullets++;
            findings.push(`[Duplicate Bullet] ${file} -> "${trimmed.slice(0, 60)}..."`);
            continue;
          }
          seenBullets.add(normKey);
        }
        cleanedLines.push(l);
      }
      keptSections.push({ heading: sec.heading, lines: cleanedLines });
    }

    if (apply && fullPath === targetFile && (graduatedSummaries.length > 0 || duplicateBullets > 0)) {
      const backupDir = path.join(rootDir, '.cartographer', 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(path.join(backupDir, `01-system-constraints-${Date.now()}.bak.md`), raw, 'utf8');

      const rebuiltParts = [];
      for (const sec of keptSections) {
        if (sec.heading) rebuiltParts.push(sec.heading);
        rebuiltParts.push(sec.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim());
      }
      if (graduatedSummaries.length > 0) {
        rebuiltParts.push('## Graduated Physical Guardrails (Enforced by Scripts & Hooks)');
        rebuiltParts.push([...new Set(graduatedSummaries)].join('\n'));
      }
      const nextContent = rebuiltParts.filter(Boolean).join('\n\n') + '\n';
      fs.writeFileSync(fullPath, nextContent, 'utf8');
    }
  }

  let totalLinesAfter = 0;
  let totalTokensAfter = 0;
  for (const file of mdFiles) {
    const raw = fs.readFileSync(path.join(rulesDir, file), 'utf8').replace(/\r?\n/g, '\n');
    totalLinesAfter += raw.split('\n').length;
    totalTokensAfter += estimateTokens(raw);
  }

  console.log(`## Rule Pruning & SNR Audit (${apply ? 'APPLIED' : 'DRY-RUN'})`);
  console.log(`- Active Physical Guardrails Detected: ${activeRules.length}/${GRADUATION_RULES.length}`);
  console.log(`- Graduated Sections Found: ${graduatedSections} | Duplicate Bullets Found: ${duplicateBullets}`);
  if (apply) {
    const savedTokens = Math.max(0, totalTokensBefore - totalTokensAfter);
    const pct = totalTokensBefore > 0 ? Math.round((savedTokens / totalTokensBefore) * 100) : 0;
    console.log(`- Context Footprint: ${totalLinesBefore} -> ${totalLinesAfter} lines (~${savedTokens} tokens saved, -${pct}% noise)`);
    const adapterScript = path.join(rootDir, '.harness', 'scripts', 'sync-adapters.mjs');
    if (fs.existsSync(adapterScript)) {
      execFileSync(process.execPath, [adapterScript], { cwd: rootDir, stdio: 'inherit' });
    }
  } else {
    for (const f of findings) console.log(`  • ${f}`);
    if (findings.length > 0) console.log('\nRun `npm run prune-rules -- --apply` to compact graduated rules and boost SNR.');
  }
}

const applyMode = process.argv.includes('--apply');
auditAndPrune(process.cwd(), applyMode);
