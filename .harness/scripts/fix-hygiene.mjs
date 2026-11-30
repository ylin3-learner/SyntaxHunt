import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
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

  // 🛡️ 防止 PROGRESS.md Last Completed hash 與 HEAD 脫節（harness:sync 事後自動 bump 殘留）
  checkProgressMdHashDrift(rootDir);

  console.log('✅ [Universal Invariant] 跨平台自適應清洗與模板雙向同步大獲全勝。');
}

/**
 * 偵測 PROGRESS.md Last Completed hash 與目前 HEAD 是否脫節。
 * 若脫節，自動 staged + commit PROGRESS.md，避免文檔殘留未 commit。
 * 透過 HARNESS_SYNC_AUTO_COMMIT=1 環境變數防止遞迴觸發。
 */
function checkProgressMdHashDrift(rootDir) {
  if (process.env.HARNESS_SYNC_AUTO_COMMIT === '1') return;

  const progressPath = path.join(rootDir, '.harness', 'state', 'PROGRESS.md');
  if (!fs.existsSync(progressPath)) return;

  const content = fs.readFileSync(progressPath, 'utf8');
  const match = content.match(/\*\*Last Completed\*\*: `([a-f0-9]+)`/);
  if (!match) return;

  const recordedHash = match[1];
  let headHash;
  try {
    headHash = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch (_) {
    return;
  }

  if (recordedHash === headHash) return;

  process.stdout.write(`\n⚠️ [PROGRESS.md Hash Drift] Last Completed (${recordedHash.slice(0, 7)}) != HEAD (${headHash.slice(0, 7)}).\n`);
  process.stdout.write('   Auto-staging and committing PROGRESS.md to close the drift...\n');

  try {
    // 實際將 PROGRESS.md 中的 Last Completed hash 更新為目前 HEAD
    const updated = content.replace(
      /\*\*Last Completed\*\*: `[a-f0-9]+`/,
      `**Last Completed**: \`${headHash}\``
    );
    if (updated !== content) {
      fs.writeFileSync(progressPath, updated, 'utf8');
    }
    execFileSync('git', ['add', '-f', path.join('.harness', 'state', 'PROGRESS.md')], { cwd: rootDir, stdio: 'pipe' });
    const env = { ...process.env, HARNESS_SYNC_AUTO_COMMIT: '1' };
    execFileSync(process.execPath, [path.join(rootDir, '.harness', 'scripts', 'safe-commit.mjs')], {
      cwd: rootDir,
      stdio: 'inherit',
      env,
    });
    process.stdout.write('   ✅ PROGRESS.md hash drift committed.\n');
    process.stdout.write('   💡 Please run `git push` to sync to remote.\n\n');
  } catch (err) {
    process.stdout.write(`   ❌ Failed to auto-commit PROGRESS.md: ${err.message}\n`);
    process.stdout.write('   💡 Run manually: git add -f .harness/state/PROGRESS.md && npm run commit && git push\n\n');
  }
}

console.log('🛠️  啟動跨專案萬能自癒修復工具...');
deepPurgeRootNamespace();
validateAndSync();