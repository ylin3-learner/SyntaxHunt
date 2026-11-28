// Pure Domain Engine — Cross-Domain Human-Friendly Documentation Composer (Zero I/O)

/**
 * 依據 HCI 漸進式揭露法則（米勒定律 <= 4 入口、長清單自動折疊），將原始專案事實轉化為人類友善結構與 LLM 寫作簡報
 */
export function buildHumanDocBlueprint({
  projectName = 'Project',
  oneLiner = '',
  intentCommands = [],
  deepInventoryRows = [],
  foldThreshold = 12,
  lang = 'zh-TW',
} = {}) {
  const isZh = lang.toLowerCase().startsWith('zh');

  // 1. 強制收斂高頻入口（HCI 米勒定律：人類首屏最多 4 個核心意圖）
  const topIntents = intentCommands.slice(0, 4).map((item, idx) => ({
    step: idx + 1,
    intent: item.intent || (isZh ? `步驟 ${idx + 1}` : `Step ${idx + 1}`),
    terminalCmd: item.terminalCmd || '',
    aiChatTrigger: item.aiChatTrigger || item.intent || '',
    outcome: item.outcome || '',
  }));

  // 2. 決定深層清單是否需要 <details> 折疊保護
  const shouldFoldInventory = deepInventoryRows.length > foldThreshold;

  // 3. 產出確定性 Markdown 骨架（供直接寫入或交由 LLM 潤飾）
  const tableHeader = isZh
    ? '| 你想做什麼？ | 打在終端機（CLI） | 打在 AI 對話框 | 系統自動完成的事 |\n| :--- | :--- | :--- | :--- |'
    : '| Your Intent | Run in Terminal (CLI) | Type in AI Chat | Automated Outcome |\n| :--- | :--- | :--- | :--- |';

  const tableRows = topIntents.map(r =>
    `| **${r.step}. ${r.intent}** | \`${r.terminalCmd}\` | \`${r.aiChatTrigger}\` | ${r.outcome} |`
  );

  const markdownSkeleton = [
    `# ${projectName}`,
    '',
    `> ${oneLiner || (isZh ? '一句話說明本專案解決的核心問題。' : 'One-sentence value proposition of this project.')}`,
    '',
    isZh ? '## 快速上手（只需記住以下核心指令）' : '## Quick Start (Core Intent Commands)',
    '',
    tableHeader,
    ...tableRows,
    '',
  ].join('\n');

  // 4. 產出供 LLM 填充領域敘事的確定性 Context Pack
  const llmWritingBrief = {
    hciRules: [
      'Keep the opening value proposition under 30 words.',
      'Never expose more than 4 primary commands in the Quick-Start table.',
      'Always provide both Terminal (CLI) and AI Agent Chat triggers side-by-side.',
      `Wrap any reference table exceeding ${foldThreshold} rows inside <details><summary>...</summary>...</details>.`,
    ],
    facts: {
      projectName,
      primaryIntentCount: topIntents.length,
      deepInventoryCount: deepInventoryRows.length,
      shouldFoldInventory,
    },
    markdownSkeleton,
  };

  return {
    topIntents,
    shouldFoldInventory,
    markdownSkeleton,
    llmWritingBrief,
  };
}
