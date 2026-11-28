import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { normalizeLineEndings } from '#core/lib/lf-normalize.mjs';
import { getUtcTimestamp } from '#core/lib/timestamp.mjs';

const rootDir = process.cwd();

function safeWriteContent(filePath, content) {
  const normalized = normalizeLineEndings(content);
  fs.writeFileSync(filePath, normalized, 'utf8');
}

function logWithTimestamp(message) {
  const ts = getUtcTimestamp();
  process.stdout.write(`[${ts}] ${message}\n`);
}

function deepPurgeRootNamespace() {
  // 🌟 跨語言平台自適應白名單 (Cross-Language Polyfill Whitelist)
  const BASE_ALLOWED = [
    'package.json', 'package-lock.json', 'README.md', 'README.zh-TW.md',
    '.gitignore', '.editorconfig', '.gitattributes', '.gitmessage',
    '.verify-state.json', 'tsconfig.e2e.json', 'playwright.config.ts',
    'init.mjs', 'lister.py', 'architecture.md', 'CLAUDE.md', 'AGENTS.md',
    // 納入常見語言的生態核心配置特徵，確保換專案時絕對不會誤殺
    'go.mod', 'go.sum', 'requirements.txt', 'pyproject.toml', 'Cargo.toml', 'CMakeLists.txt'
  ];
  const ALLOWED_ROOT_FILES = new Set(BASE_ALLOWED);

  try {
    const rootItems = fs.readdirSync(rootDir);
    for (const item of rootItems) {
      const fullPath = path.join(rootDir, item);
      const stat = fs.statSync(fullPath);

      if (stat.isFile() && (!ALLOWED_ROOT_FILES.has(item) || /[^a-zA-Z0-9._-]/.test(item) || item === 'nul' || item === '=80%')) {
        process.stdout.write(`🧹 [Universal Purge] Vaporizing project artifact: "${item}"\n`);
        fs.unlinkSync(fullPath);
      }
    }

    // 清除任何改炸的歷史殘留
    const legacyRouter = path.join(rootDir, '.cartographer/kernel/router.mjs');
    const legacyTelemetry = path.join(rootDir, '.cartographer/kernel/telemetry.mjs');
    if (fs.existsSync(legacyRouter)) fs.unlinkSync(legacyRouter);
    if (fs.existsSync(legacyTelemetry)) fs.unlinkSync(legacyTelemetry);

  } catch (err) {}
}
// 🌟 安全清理：僅在目錄完全為空（無子檔案或子目錄）時移除 src/ 與 e2e/
function purgeEmptyRootDirectories() {
  const dirsToCheck = ["src", "e2e"];
  for (const dirName of dirsToCheck) {
    const dirPath = path.join(rootDir, dirName);
    try {
      if (!fs.existsSync(dirPath)) continue;
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      if (entries.length === 0) {
        process.stdout.write(`🧹 [Purge Empty] Removing empty directory: "${dirName}"`);
        fs.rmdirSync(dirPath);
      }
    } catch (err) {}
  }
}

function validateAndSync() {
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  const scriptDir = path.join(rootDir, '.harness', 'scripts');
  const tplScriptDir = path.join(rootDir, 'templates', '.harness', 'scripts');
  fs.mkdirSync(tplScriptDir, { recursive: true });
  if (fs.existsSync(scriptDir)) {
    for (const file of fs.readdirSync(scriptDir).filter(f => f.endsWith('.mjs'))) {
      const raw = fs.readFileSync(path.join(scriptDir, file), 'utf8');
      safeWriteContent(path.join(tplScriptDir, file), raw);
    }
  }

  const coreDir = path.join(rootDir, 'core');
  const tplCoreDir = path.join(rootDir, 'templates', 'core');
  if (fs.existsSync(coreDir) && fs.existsSync(tplCoreDir)) {
    const syncFiles = (src, dest) => {
      if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
      for (const e of fs.readdirSync(src, { withFileTypes: true })) {
        const sPath = path.join(src, e.name);
        const dPath = path.join(dest, e.name);
        if (e.isDirectory()) syncFiles(sPath, dPath);
        else fs.writeFileSync(dPath, fs.readFileSync(sPath));
      }
    };
    syncFiles(coreDir, tplCoreDir);
  }

  const planPath = path.join(rootDir, '.harness', 'state', 'ACTIVE_PLAN.json');
  const tokenPath = path.join(rootDir, '.harness/state/.plan-token');
  if (fs.existsSync(planPath)) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(planPath, 'utf8')).digest('hex');
    fs.writeFileSync(tokenPath, hash + '\n', 'utf8');
  }
  console.log('✅ [Universal Invariant] 跨平台自適應清洗與模板雙向同步大獲全勝。');
}

console.log('🛠️  啟動跨專案萬能自癒修復工具...');
deepPurgeRootNamespace();
validateAndSync();