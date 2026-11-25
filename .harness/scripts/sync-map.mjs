#!/usr/bin/env node
// Thin CLI wrapper — idempotent sync map generation & async background pipeline orchestrator
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractRuntimeContext } from './extract-runtime.mjs';
import { generateMapMd } from './generate-map-md.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.json', '.prisma', '.sql']);
const IGNORE_DIRS = new Set(['node_modules', '.git', '.cartographer', 'dist', 'build', '.next', 'coverage', '__pycache__', 'out', 'playwright-report', 'test-results', 'backups']);

async function main() {
  const ROOT = process.cwd();
  const ASYNC_BG = process.argv.includes('--async');
  const FORCE = process.argv.includes('--force');
  const CART_DIR = path.join(ROOT, '.cartographer');
  const manifestPath = path.join(CART_DIR, 'manifest.json');
  const mapPath = path.join(CART_DIR, 'PROJECT_MAP.md');

  const prevManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { files: {} };

  const files = {};
  const entries = fs.readdirSync(ROOT, { recursive: true });

  for (const entry of entries) {
    const relNormalized = entry.replace(/\\/g, '/');
    if (relNormalized.split('/').some(part => IGNORE_DIRS.has(part))) continue;

    const fullPath = path.join(ROOT, entry);
    if (!fs.statSync(fullPath).isFile()) continue;

    const ext = path.extname(fullPath);
    if (!TARGET_EXTS.has(ext)) continue;

    const content = fs.readFileSync(fullPath, 'utf8');
    const relKey = path.relative(ROOT, fullPath);
    files[relKey] = {
      hash: crypto.createHash('sha256').update(content).digest('hex').slice(0, 16),
      size: content.length,
    };
  }

  const rawDir = path.join(CART_DIR, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  const prevJson = JSON.stringify(prevManifest.files || {});
  const nextJson = JSON.stringify(files);
  const unchanged = prevJson === nextJson && fs.existsSync(manifestPath) && fs.existsSync(mapPath);

  if (!unchanged || FORCE) {
    const manifest = { generatedAt: new Date().toISOString(), files };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }

  console.log(`[sync-map] Synced ${Object.keys(files).length} files.`);

  if (unchanged && !FORCE) {
    console.log('[sync-map] No file hash changes detected; skipped map regeneration.');
    return;
  }

  if (ASYNC_BG) {
    const rtScript = path.join(__dirname, 'extract-runtime.mjs');
    const mapScript = path.join(__dirname, 'generate-map-md.mjs');
    const bgCode = `import(${JSON.stringify('file://' + rtScript.replace(/\\/g, '/'))}).then(m => m.extractRuntimeContext(process.cwd())); import(${JSON.stringify('file://' + mapScript.replace(/\\/g, '/'))}).then(m => m.generateMapMd(process.cwd()));`;
    const child = spawn(process.execPath, ['--input-type=module', '-e', bgCode], {
      cwd: ROOT,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    console.log('[sync-map] Dispatched runtime extraction & PROJECT_MAP.md generation to background.');
    return;
  }

  extractRuntimeContext(ROOT);
  generateMapMd(ROOT);
}

main();
