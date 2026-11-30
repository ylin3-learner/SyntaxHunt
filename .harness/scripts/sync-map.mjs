#!/usr/bin/env node
// Thin CLI wrapper — Incremental Hash-Cached AST/Regex Sync Map & Pipeline Orchestrator
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveHarnessPaths } from './lib/paths.mjs';
import { parseWebModule, preloadTsCompiler } from '../../core/adapters/web-ts.adapter.mjs';
import { extractRuntimeContext } from './extract-runtime.mjs';
import { decayRecords } from '../../core/lib/env-profile.mjs';
import { generateMapMd } from './generate-map-md.mjs';

const paths = resolveHarnessPaths();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TARGET_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.py', '.json', '.prisma', '.sql']);
const CODE_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue']);
const IGNORE_DIRS = new Set(['node_modules', '.git', '.cartographer', 'dist', 'build', '.next', 'coverage', '__pycache__', 'out', 'playwright-report', 'test-results', 'backups', 'templates']);

async function main() {
  const ROOT = paths.projectRoot;
  const ASYNC_BG = process.argv.includes('--async');
  const FORCE = process.argv.includes('--force');
  const CART_DIR = path.join(ROOT, '.cartographer');
  const manifestPath = path.join(CART_DIR, 'manifest.json');
  const mapPath = path.join(CART_DIR, 'PROJECT_MAP.md');

  const prevManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { files: {} };
  const prevFiles = prevManifest.files || {};

  const hasTsCompiler = Boolean(await preloadTsCompiler(ROOT));
  const activeEngine = hasTsCompiler ? 'typescript-ast' : 'regex-fallback';

  const files = {};
  const entries = fs.readdirSync(ROOT, { recursive: true });
  let parsedCount = 0;
  let cachedCount = 0;

  for (const entry of entries) {
    const relNormalized = entry.replace(/\\/g, '/');
    if (relNormalized.split('/').some(part => IGNORE_DIRS.has(part))) continue;

    const fullPath = path.join(ROOT, entry);
    if (!fs.statSync(fullPath).isFile()) continue;

    const ext = path.extname(fullPath);
    if (!TARGET_EXTS.has(ext)) continue;

    const content = fs.readFileSync(fullPath, 'utf8');
    const relKey = path.relative(ROOT, fullPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
    const prevEntry = prevFiles[relKey] || prevFiles[relNormalized];

    if (CODE_EXTS.has(ext)) {
      if (!FORCE && prevEntry && prevEntry.hash === hash && Array.isArray(prevEntry.imports) && prevEntry.parser === activeEngine) {
        files[relKey] = prevEntry;
        cachedCount++;
      } else {
        const parsed = parseWebModule(content, relNormalized, { rootDir: ROOT });
        files[relKey] = {
          hash,
          size: content.length,
          parser: parsed.parser,
          imports: parsed.imports,
          exports: parsed.exports,
          branchCount: parsed.branchCount,
        };
        parsedCount++;
      }
    } else {
      files[relKey] = { hash, size: content.length };
    }
  }

  const rawDir = path.join(CART_DIR, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  const prevHashes = JSON.stringify(Object.fromEntries(Object.entries(prevFiles).map(([k, v]) => [k, v.hash])));
  const nextHashes = JSON.stringify(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v.hash])));
  const unchanged = prevHashes === nextHashes && fs.existsSync(manifestPath) && fs.existsSync(mapPath);

  if (!unchanged || FORCE || parsedCount > 0) {
    const manifest = { generatedAt: new Date().toISOString(), engine: activeEngine, files };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
  }

  console.log(`[sync-map] Synced ${Object.keys(files).length} files (engine: ${activeEngine}, parsed: ${parsedCount}, cached: ${cachedCount}).`);

  // Decay directoryWeights in env-profile.json (SSOT metabolism)
  const envProfilePath = path.join(paths.projectRoot, '.cartographer', 'env-profile.json');
  if (fs.existsSync(envProfilePath)) {
    try {
      const existingProfile = JSON.parse(fs.readFileSync(envProfilePath, 'utf8'));
      if (existingProfile.directoryWeights) {
        const decayed = decayRecords(
          Object.entries(existingProfile.directoryWeights).map(([key, value]) => ({ key, value })),
          30,
          30,
          new Date()
        );
        const newWeights = Object.fromEntries(decayed);
        // shallow merge: only add new keys, never overwrite existing
        existingProfile.directoryWeights = {
          ...existingProfile.directoryWeights,
          ...newWeights
        };
        fs.writeFileSync(envProfilePath, JSON.stringify(existingProfile, null, 2) + '\n', 'utf8');
      }
    } catch {}
  }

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
