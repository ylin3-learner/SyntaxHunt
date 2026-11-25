#!/usr/bin/env node
// Thin CLI wrapper — Deterministic JSONL execution trace logger
import fs from 'node:fs';
import path from 'node:path';
import { createTraceSpan } from '#core/domain/models.mjs';

export function appendTraceSpan(rootDir, { tool, target = '', exitCode = 0, durationMs = 0, error = null } = {}) {
  try {
    const traceDir = path.join(rootDir, '.cartographer', 'traces');
    const traceFile = path.join(traceDir, 'latest.jsonl');
    fs.mkdirSync(traceDir, { recursive: true });
    let step = 1;
    if (fs.existsSync(traceFile)) {
      const existing = fs.readFileSync(traceFile, 'utf8').trim();
      if (existing) step = existing.split(/\r?\n/).length + 1;
    }
    const span = createTraceSpan({ step, tool, target, exitCode, durationMs, error });
    fs.appendFileSync(traceFile, JSON.stringify(span) + '\n', 'utf8');
    return span;
  } catch (_) {
    return null;
  }
}

function main() {
  const cmd = process.argv[2] || 'record';
  const rootDir = process.cwd();
  const traceFile = path.join(rootDir, '.cartographer', 'traces', 'latest.jsonl');

  if (cmd === 'clear') {
    if (fs.existsSync(traceFile)) fs.unlinkSync(traceFile);
    console.log('[trace-logger] Cleared latest.jsonl');
    process.exit(0);
  }

  const getArg = (prefix, fallback = '') => {
    const found = process.argv.find(a => a.startsWith(prefix));
    return found ? found.slice(prefix.length).trim() : fallback;
  };

  const tool = getArg('--tool=', 'cli');
  const target = getArg('--target=', '');
  const exitCode = Number(getArg('--exit=', '0')) || 0;
  const durationMs = Number(getArg('--duration=', '0')) || 0;

  const span = appendTraceSpan(rootDir, { tool, target, exitCode, durationMs });
  console.log(`[trace-logger] Recorded step #${span?.step ?? '?'}: ${tool} (${target})`);
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('trace-logger.mjs')) {
  main();
}
