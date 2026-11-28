#!/usr/bin/env node
// Deterministic Bilingual README Sync, Human Cheat-Sheet Generator & LLM Context Brief
import fs from 'node:fs';
import path from 'node:path';

const COMMAND_DESCRIPTIONS = {
  'go': { en: '[Human 1/4] Start session: sync map, prune cold rules & load status', zh: '【人類必記 1/4】開工一鍵準備：同步地圖、修剪冷規則並載入最新狀態' },
  'check': { en: '[Human 2/4] Pre-flight check: fast verify, timeout audit & ablation benchmark', zh: '【人類必記 2/4】完工一鍵體檢：秒級指紋驗證、超時稽核與消融對照' },
  'ship': { en: '[Human 3/4] One-click deliver: sync bilingual docs, templates & structured commit', zh: '【人類必記 3/4】一鍵安全交付：同步雙語文件、鏡像範本並自動結構化提交' },
  'cloak': { en: '[Human 4/4] Enterprise stealth mode: recommend track & build XOR black-box', zh: '【人類必記 4/4】公司隱形模式：推演最佳軌道並打包零落地 XOR 加密黑盒' },
  'sync-map': { en: 'Index codebase AST/imports & regenerate `.cartographer/PROJECT_MAP.md`', zh: '掃描全倉依賴並重建 `.cartographer/PROJECT_MAP.md` 拓撲地圖' },
  'inject-context': { en: 'Extract 1-hop dependency blast radius & invariants for target files', zh: '針對目標檔案萃取 1-hop 爆炸半徑與架構不變量' },
  'validate-plan': { en: 'Validate `.cartographer/implementation_plan.md` before multi-file edits', zh: '多檔修改前驗證 `.cartographer/implementation_plan.md` 完整性' },
  'plan:sprints': { en: 'Order target files via Kahn topological sort into progressive Micro-Sprints', zh: '依依賴拓撲自動排序並切分為漸進式 Micro-Sprint 執行藍圖' },
  'verify': { en: 'Run 10 static hygiene gates, core coverage (>=80%) & SHA-256 fast cache', zh: '執行 10 道靜態衛生防線、核心覆蓋率（>=80%）與 SHA-256 指紋快取驗證' },
  'test': { en: 'Run full 20-item deterministic harness regression suite', zh: '執行全套 20 項自動化回歸與煙霧測試' },
  'eval': { en: 'Run sandboxed benchmark & trace anomaly diagnostics', zh: '執行隔離沙盒基準評測與執行軌跡異常診斷' },
  'commit:context': { en: 'Fast targeted gate (<10s) + deterministic commit metadata & evolution snapshot', zh: '快速目標驗證（<10s）並自動萃取提交上下文與演化適應度快照' },
  'commit': { en: 'Memory-assembled structured git commit with auto-parity & gotcha persistence', zh: '結構化安全提交（自動雙向同步範本並沉澱修復教訓）' },
  'sync-push': { en: 'Safe push wrapper enforcing pre-push hygiene & clean working tree', zh: '安全推送檢查器（確保推送前全門禁通過且工作區乾淨）' },
  'harness:prune': { en: 'Archive low-vitality rules (`score < -2.0`) & refresh progressive L0 index', zh: '冷歸檔低活性規則（`score < -2.0`）並刷新漸進式 L0 索引表' },
  'harness:ablate': { en: 'Run 4-arm counterfactual ablation study in isolated `git worktree` sandbox', zh: '在隔離 `git worktree` 沙盒執行四組反事實消融對照實驗' },
  'deploy:advisor': { en: 'Recommend optimal Track A (local black-box) vs Track B (cloud proxy) MCP config', zh: '依企業 DLP/外網限制推薦雙軌隱形黑盒（軌道 A/B）與全域 MCP 設定' },
  'build:stealth': { en: 'Bundle & XOR-seal core modules into zero-footprint `dist/` black-box artifacts', zh: '將核心演算法打包並 XOR 加密封裝為公司倉庫零落地的雙模黑盒' },
  'audit:timeouts': { en: 'Audit synchronous subprocess calls for missing timeout guards (<15s budget)', zh: '巡檢同步子進程呼叫是否具備超時護欄（符合 15s Agent 安全預算）' },
  'sync-docs': { en: 'Sync bilingual capability/command tables & emit `--brief` context for LLM prose updates', zh: '同步雙語能力與指令表，並支援 `--brief` 確定性揭露缺漏文件上下文給 LLM' },
  'harness:sync': { en: 'Dogfooding two-way sync (`core/` <-> `templates/`), map & handoff report', zh: '套件自舉雙向同步（`core/` <-> `templates/`）、地圖與交接報告' },
};

function extractSummary(filePath) {
  if (!fs.existsSync(filePath)) return '';
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/).slice(0, 8);
  for (const line of lines) {
    const clean = line.trim();
    if (clean.startsWith('// Thin CLI wrapper — ')) return clean.replace(/^\/\/ Thin CLI wrapper —\s*/, '');
    if (clean.startsWith('//') && !clean.startsWith('#!') && !clean.includes('Thin CLI wrapper')) return clean.replace(/^\/\/\s*/, '');
    if (clean.startsWith('*') && !clean.startsWith('/**') && !clean.startsWith('*/') && !clean.includes('@module')) return clean.replace(/^\*\s*/, '');
  }
  return 'Core harness module';
}

function scanModules(rootDir) {
  const dirs = [
    { dir: 'core/domain', layer: 'Domain' },
    { dir: 'core/services', layer: 'Service' },
    { dir: 'core/adapters', layer: 'Adapter' },
    { dir: 'core/application', layer: 'Application' },
    { dir: '.harness/scripts', layer: 'CLI / Gate' },
  ];
  const rows = [];
  for (const { dir, layer } of dirs) {
    const abs = path.join(rootDir, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs).sort()) {
      if (!f.endsWith('.mjs')) continue;
      rows.push({ file: `${dir}/${f}`, layer, summary: extractSummary(path.join(abs, f)) });
    }
  }
  return rows;
}

function replaceBlock(content, markerName, newBody) {
  const startTag = `<!-- ${markerName}:START -->`;
  const endTag = `<!-- ${markerName}:END -->`;
  const sIdx = content.indexOf(startTag);
  const eIdx = content.indexOf(endTag);
  if (sIdx === -1 || eIdx === -1 || eIdx <= sIdx) return content;
  return `${content.slice(0, sIdx + startTag.length)}\n${newBody}\n${content.slice(eIdx)}`;
}

function extractMarkdownHeadings(text) {
  const headings = [];
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith('```')) { inFence = !inFence; continue; }
    if (!inFence && /^#{1,3}\s+/.test(line)) headings.push(line.trim());
  }
  return headings;
}

export function auditBilingualDocs(rootDir = process.cwd()) {
  const enPath = path.join(rootDir, 'README.md');
  const zhPath = path.join(rootDir, 'README.zh-TW.md');
  const pkgPath = path.join(rootDir, 'package.json');

  const enText = fs.existsSync(enPath) ? fs.readFileSync(enPath, 'utf8') : '';
  const zhText = fs.existsSync(zhPath) ? fs.readFileSync(zhPath, 'utf8') : '';
  const pkg = fs.existsSync(pkgPath) ? JSON.parse(fs.readFileSync(pkgPath, 'utf8')) : { scripts: {} };

  const enHeadings = extractMarkdownHeadings(enText);
  const zhHeadings = extractMarkdownHeadings(zhText);

  const ignoreScripts = new Set(['test:harness', 'verify:e2e', 'eval:diagnose', 'extract-skeleton']);
  const missingInEn = [];
  const missingInZh = [];

  for (const scriptName of Object.keys(pkg.scripts || {})) {
    if (ignoreScripts.has(scriptName)) continue;
    if (!enText.includes(scriptName)) missingInEn.push(scriptName);
    if (!zhText.includes(scriptName)) missingInZh.push(scriptName);
  }

  return {
    headingParity: enHeadings.length === zhHeadings.length,
    enHeadingCount: enHeadings.length,
    zhHeadingCount: zhHeadings.length,
    missingScriptsInEn: missingInEn,
    missingScriptsInZh: missingInZh,
  };
}

export function buildDocContextBrief(rootDir = process.cwd()) {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const audit = auditBilingualDocs(rootDir);
  const commandEntries = Object.keys(pkg.scripts || {})
    .filter(k => COMMAND_DESCRIPTIONS[k])
    .map(k => ({
      command: `npm run ${k}`,
      script: pkg.scripts[k],
      enSummary: COMMAND_DESCRIPTIONS[k].en,
      zhSummary: COMMAND_DESCRIPTIONS[k].zh,
    }));

  const targetSections = {};
  for (const docName of ['README.md', 'README.zh-TW.md']) {
    const p = path.join(rootDir, docName);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    const sec5Idx = lines.findIndex(l => l.startsWith('## 5.') || l.startsWith('## 五、'));
    targetSections[docName] = {
      anchorLine: sec5Idx >= 0 ? sec5Idx + 1 : 1,
      excerpt: sec5Idx >= 0 ? lines.slice(sec5Idx, sec5Idx + 12).join('\n') : lines.slice(0, 12).join('\n'),
    };
  }

  return {
    instruction: 'Use this deterministic brief to update human-readable narrative sections in README.md and README.zh-TW.md without scanning the whole repo.',
    audit,
    documentedCommands: commandEntries,
    targetSections,
  };
}

export function syncBilingualDocs(rootDir = process.cwd()) {
  const pkg = fs.existsSync(path.join(rootDir, 'package.json'))
    ? JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'))
    : { scripts: {} };

  const activeCmds = Object.keys(pkg.scripts || {}).filter(k => COMMAND_DESCRIPTIONS[k]);
  const enCmdTable = [
    '| Command | Human-Readable Purpose |',
    '| :--- | :--- |',
    ...activeCmds.map(k => `| \`npm run ${k}\` | ${COMMAND_DESCRIPTIONS[k].en} |`),
  ].join('\n');

  const zhCmdTable = [
    '| 指令 | 人類可讀功能說明 |',
    '| :--- | :--- |',
    ...activeCmds.map(k => `| \`npm run ${k}\` | ${COMMAND_DESCRIPTIONS[k].zh} |`),
  ].join('\n');

  const modules = scanModules(rootDir);
  const enModTable = [
    '| Layer | Module Path | Deterministic Responsibility (Auto-Scanned) |',
    '| :--- | :--- | :--- |',
    ...modules.map(m => `| \`${m.layer}\` | \`${m.file}\` | ${m.summary} |`),
  ].join('\n');

  const zhModTable = [
    '| 架構分層 | 模組路徑 | 確定性職責（自動從源碼註解擷取） |',
    '| :--- | :--- | :--- |',
    ...modules.map(m => `| \`${m.layer}\` | \`${m.file}\` | ${m.summary} |`),
  ].join('\n');

  const updated = [];
  for (const [docName, cmdTable, modTable] of [
    ['README.md', enCmdTable, enModTable],
    ['README.zh-TW.md', zhCmdTable, zhModTable],
  ]) {
    const p = path.join(rootDir, docName);
    if (!fs.existsSync(p)) continue;
    const orig = fs.readFileSync(p, 'utf8');
    let next = replaceBlock(orig, 'HARNESS:AUTO-COMMANDS', cmdTable);
    next = replaceBlock(next, 'HARNESS:AUTO-CAPABILITIES', modTable);
    if (orig !== next) {
      fs.writeFileSync(p, next, 'utf8');
      updated.push(docName);
    }
  }
  const audit = auditBilingualDocs(rootDir);
  return { totalModules: modules.length, totalCommands: activeCmds.length, updated, audit };
}

if ((process.argv.at(1) || '').endsWith('sync-docs.mjs')) {
  if (process.argv.includes('--brief')) {
    console.log(JSON.stringify(buildDocContextBrief(process.cwd()), null, 2));
    process.exit(0);
  }
  const res = syncBilingualDocs(process.cwd());
  console.log(`[sync-docs] Indexed ${res.totalCommands} commands & ${res.totalModules} modules. Updated: ${res.updated.join(', ') || 'none (already in sync)'}.`);
  if (!res.audit.headingParity) {
    console.warn(`⚠️  [sync-docs] Bilingual heading drift: README.md (${res.audit.enHeadingCount}) vs README.zh-TW.md (${res.audit.zhHeadingCount})`);
  }
}
