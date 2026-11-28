#!/usr/bin/env node
// Safe file writer — atomic write via Base64 argument or STDIN, with node --check validation
// Usage: node .harness/scripts/safe-write.mjs <path> --base64 <base64data>
//   OR:  cat <file> | node .harness/scripts/safe-write.mjs <path> --stdin
//   --base64: content is provided as Base64-encoded argument
//   --stdin:  read content from stdin (raw text, no Base64 encoding needed)
// Writes atomically (write to temp file, then rename) to avoid partial corrupt reads.
// Validates with node --check after write. Exits 0 on success, 1 on failure.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// parseArgs: parse CLI args after the path parameter
// Expected: node safe-write.mjs <path> [--base64 <data>] [--stdin]
function parseArgs(args) {
  // First arg is always the path
  const targetPath = args[0];
  const remaining = args.slice(1);
  let data = '';
  let useStdin = false;
  let i = 0;
  while (i < remaining.length) {
    const a = remaining[i];
    if (a === '--base64') {
      i++;
      if (i < remaining.length) {
        data = remaining[i];
      } else {
        console.error('Error: --base64 requires a data argument');
        process.exit(1);
      }
    } else if (a === '--stdin') {
      useStdin = true;
    } else {
      // Unknown flag, skip
      i++;
    }
  }
  return { targetPath, data, useStdin };
}

// readStdinFromPipe: read all stdin content using a simple approach
// Pipes stdin content directly, works with both interactive and piped input
function readStdinFromPipe() {
  // This function returns a promise that resolves when stdin is done
  return new Promise((resolve) => {
    const chunks = [];
    // When stdin is piped, 'data' events fire and 'end' fires when pipe closes
    process.stdin.on('data', (chunk) => {
      chunks.push(chunk.toString('utf8'));
    });
    process.stdin.on('end', () => {
      resolve(chunks.join(''));
    });
    process.stdin.on('error', (err) => {
      console.error('Stdin error: ' + err.message);
      resolve('');
    });
    // Do NOT call resume() here - let the pipe handler manage the flow
    // If stdin is already flowing, data events will fire naturally
    // Set a reasonable timeout
    setTimeout(() => {
      // If we get here without 'end' firing, just resolve with what we have
      resolve(chunks.join(''));
    }, 10000);
  });
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.error('Usage: node safe-write.mjs <path> [--base64 <base64data>] [--stdin]');
    process.exit(1);
  }
  const { targetPath, data, useStdin } = parseArgs(args);

// --- Hard Guard 1: Git 髒工作區熔斷 ---
const porcelain = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf-8' }).trim();
const untrackedCount = porcelain ? porcelain.split('\n').filter(l => l.startsWith('??')).length : 0;
const hasAllowDirty = args.includes('--allow-dirty');
if (untrackedCount >= 3 && !hasAllowDirty) {
  console.error('❌ [HARD GUARD] 工作區已有 >= 3 個未提交檔案，請先執行 Git Checkpoint 再擴散修改');
  process.exit(1);
}

// --- Hard Guard 2: 核心架構思考憑證守衛 ---
const gateTarget = args[0];
if (gateTarget && !gateTarget.includes('--base64') && !gateTarget.includes('--stdin')) {
  const planTokenPath = '.harness/state/.plan-token';
  const activePlanPath = '.harness/state/ACTIVE_PLAN.json';
  const planTokenExists = fs.existsSync(planTokenPath);
  const isCorePath = gateTarget.startsWith('core/') || gateTarget.startsWith('./core/') || gateTarget.startsWith('..//core/');
  if (isCorePath && !planTokenExists) {
    console.error('❌ [HARD GUARD] 修改 core/ 前必須先填寫 .harness/state/ACTIVE_PLAN.json 並通過 plan-validator 核發憑證');
    console.error('❌ [HARD GUARD] 缺少憑證檔案: .harness/state/.plan-token');
    process.exit(1);
  }
  // If plan token exists, also ensure ACTIVE_PLAN.json exists
  if (planTokenExists && !fs.existsSync(activePlanPath)) {
    console.warn('⚠️  Warning: .plan-token exists but ACTIVE_PLAN.json is missing. Run plan-validator to regenerate.');
  }
}

// Determine content source
  let content = '';
  if (useStdin) {
    content = await readStdinFromPipe();
  } else if (data) {
    // Base64-encoded data provided as CLI argument
    if (!/^[A-Za-z0-9+/=]+$/.test(data.replace(/\s/g, ''))) {
      console.error('Error: Invalid Base64 format in data argument');
      process.exit(1);
    }
    content = Buffer.from(data, 'base64').toString('utf8');
  } else {
    console.error('Error: Either --base64 <data> or --stdin must be provided');
    process.exit(1);
  }

  // Ensure directory exists
  const dir = path.dirname(targetPath);
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch (e) {
    console.error('Error: Cannot create directory ' + dir + ': ' + e.message);
    process.exit(1);
  }

  // Ensure temp directory exists
  const tmpDir = path.join(dir, '.tmp-write');
  try {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
  } catch (e) {
    console.error('Error: Cannot create temp directory ' + tmpDir + ': ' + e.message);
    process.exit(1);
  }

  // Write to temp file in same directory (for atomic rename on same filesystem)
  const tmpPath = path.join(tmpDir, String(Date.now()) + '-' + Math.random().toString(36).slice(2, 15));
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8' });
    // Atomic rename (same filesystem guarantee)
    fs.renameSync(tmpPath, targetPath);
    // Validate with node --check
    try {
      execFileSync(process.execPath, ['--check', targetPath], { stdio: 'pipe' });
    } catch (e) {
      // Roll back: node --check failed after rename
      try { fs.unlinkSync(targetPath); } catch (_) {}
      console.error('Error: node --check failed for ' + targetPath);
      console.error('Details: ' + (typeof e.message === 'string' ? e.message.trim() : String(e)));
      process.exit(1);
    }
    const lineCount = content.split('\n').length;
    console.log('✅ Safe write completed: ' + targetPath + ' (' + content.length + ' bytes, ' + lineCount + ' lines)');
    process.exit(0);
  } catch (e) {
    // Clean up temp file if it exists
    try { fs.unlinkSync(tmpPath); } catch (_) {}
    console.error('Error: Failed to write ' + targetPath + ': ' + (typeof e.message === 'string' ? e.message.trim() : String(e)));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('Fatal unexpected error: ' + e);
  process.exit(1);
});