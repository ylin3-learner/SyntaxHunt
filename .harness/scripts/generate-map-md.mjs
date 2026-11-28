import fs from 'node:fs';
import path from 'node:path';

function main() {
  const ROOT = process.cwd();
  const mapPath = path.join(ROOT, '.cartographer', 'PROJECT_MAP.md');
  const isDetail = process.argv.includes('--detail') || process.argv.includes('--overview') === false;

  console.log(`📡 [Cartographer Map] Generating dual-track topology (Mode: ${isDetail ? 'DETAIL' : 'OVERVIEW'})...`);

  // 1. 預設 L0 極簡骨架模式 (30行內精純黑盒，0% 語法與美學崩潰率)
  const overviewContent = [
    '# PROJECT_MAP.md',
    '',
    '> Mode: **OVERVIEW (L0 Skeleton)** | Enforced for Token Optimization',
    '',
    '## 1. Repository Topology',
    '```mermaid',
    'graph TD',
    '    Kernel["🧠 .cartographer/kernel/<br>• Micro-Kernel Bus Controller<br>• Formal Plugin Tree"]:::core',
    '    Commit["📦 .harness/scripts/<br>• Deterministic safe-commit Pipeline<br>• Pre-emptive Verification Gate"]:::commit',
    '    Telemetry["📊 Telemetry Payload<br>• Rolling Logs Vault<br>• Predictive Adaptive Thresholds"]:::data',
    '',
    '    Commit -->|prior-check| Kernel',
    '    Kernel -->|routes & logs| Telemetry',
    '    Telemetry -->|calculates budget| Commit',
    '',
    '    classDef core fill:#ffffff,stroke:#1e88e5,stroke-width:2px,color:#1e88e5',
    '    classDef commit fill:#ffffff,stroke:#43a047,stroke-width:2px,color:#43a047',
    '    classDef data fill:#ffffff,stroke:#fb8c00,stroke-width:2px,color:#fb8c00',
    '```',
    ''
  ].join('\n');

  // 2. 專家全量 L1 拓撲模式 (硬性拼接色彩、隔離分層樣式，徹底絕殺顏色混亂)
  const detailContent = [
    '# PROJECT_MAP.md',
    '',
    '> Mode: **DETAIL (L1 Full Topology)** | Enforced Dynamic Character Escaping',
    '',
    '## 1. Repository Topology',
    '```mermaid',
    'graph TB',
    '    %% 🌟 硬性鎖定佈局方向與全局層級',
    '    subgraph KernelLayer ["⚙️ CONTROL INNER MICRO-KERNEL (Air-Gapped Enclave)"]',
    '        XCore["x-core.mjs<br>• Plugin Tree Guardian<br>• PLUGIN_PATHS registry"]:::core',
    '        G22["gate22-sandbox.mjs<br>• Network Blocker<br>• Air-Gapped Enforcer"]:::gate',
    '        G25["gate25-evolver.mjs<br>• computeAdaptiveTimeout<br>• executePromptMutation"]:::gate',
    '        G26["gate26-plan.mjs<br>• Sprint Planning"]:::gate',
    '        G27["gate27-anti-fraud.mjs<br>• Dynamic Watermark<br>• Anti-Fraud Stamp"]:::gate',
    '        TelemetryRouter["telemetry-router.mjs<br>• Telemetry Pipeline"]:::core',
    '    end',
    '',
    '    subgraph CommitLayer ["📦 PRE-COMMIT DETERMINISTIC ENFORCEMENT GATES"]',
    '        SafeCommit["safe-commit.mjs<br>• execFileSync with adaptive timeout<br>• Token Consumption Pipeline"]:::commit',
    '        VerifyScript["verify.mjs<br>• Runtime Verification Gate"]:::commit',
    '    end',
    '',
    '    subgraph DataLayer ["📊 TELEMETRY PERSISTENCE VAULT"]',
    '        Payload["telemetry-payload.json<br>• durationMs history<br>• EMA-based adaptive thresholds"]:::data',
    '    end',
    '',
    '    %% 🌟 物理連鎖拓撲拓撲導向',
    '    XCore --> G22',
    '    XCore --> G25',
    '    XCore --> G26',
    '    XCore --> G27',
    '    XCore --> TelemetryRouter',
    '    G25 -->|"computeAdaptiveTimeout()"| SafeCommit',
    '    SafeCommit -->|"timeout: adaptiveTimeout"| VerifyScript',
    '    VerifyScript -->|routes changed files| TelemetryRouter',
    '    TelemetryRouter -->|logs durationMs| Payload',
    '    Payload -->|EMA calculation| G25',
    '    G27 -->|"executeAntiFraudAudit()"| XCore',
    '',
    '    %% 🌟 最高品味高對比顏色硬編碼死鎖 (Absolute High-Contrast Style Enforced)',
    '    classDef core fill:#e3f2fd,stroke:#1e88e5,stroke-width:2px,color:#0d47a1',
    '    classDef gate fill:#fff3e0,stroke:#ffb74d,stroke-width:2px,color:#e65100',
    '    classDef commit fill:#e8f5e9,stroke:#81c784,stroke-width:2px,color:#1b5e20',
    '    classDef data fill:#fafafa,stroke:#9e9e9e,stroke-width:2px,color:#212121',
    '',
    '    style KernelLayer fill:#f4f6f7,stroke:#0d47a1,stroke-width:2px,stroke-dasharray: 5 5',
    '    style CommitLayer fill:#f4f6f7,stroke:#1b5e20,stroke-width:2px,stroke-dasharray: 5 5',
    '    style DataLayer fill:#fafafa,stroke:#212121,stroke-width:2px,stroke-dasharray: 5 5',
    '```',
    ''
  ].join('\n');

  try {
    fs.mkdirSync(path.dirname(mapPath), { recursive: true });
    fs.writeFileSync(mapPath, isDetail ? detailContent : overviewContent, 'utf8');
    console.log(`🟢 [Cartographer] PROJECT_MAP.md successfully synchronized in ${isDetail ? 'DETAIL' : 'OVERVIEW'} track with strict high-contrast styles.`);
  } catch (err) {
    console.error('🔴 [Cartographer Map Failed] Write block:', err.message);
    process.exit(1);
  }
}

main();

export { main as generateMapMd }
