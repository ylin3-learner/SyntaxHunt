import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function main() {
  const ROOT = process.cwd();
  
  console.log('\n\x1b[35m================ 🕵️‍♂️ META-HARNESS FORENSICS AUDIT MATRIX ================\x1b[0m');
  console.log('Extracting live cryptographic fingerprints, telemetry, and plugin metrics...\n');

  // 📡 FACTS 1: 物理起底狀態指紋印記
  const stampPath = path.join(ROOT, '.cartographer/.verified-stamp.json');
  console.log('\x1b[36m[FACTS 1] Cryptographic Verified Stamp (.verified-stamp.json):\x1b[0m');
  if (fs.existsSync(stampPath)) {
    console.log(fs.readFileSync(stampPath, 'utf8').trim());
  } else {
    console.log('❌ [NOT FOUND] No verified stamp established. Run verify gate first.');
  }

  // 📡 FACTS 2: 物理起底時序自適應快取數據
  const telemetryPath = path.join(ROOT, '.cartographer/telemetry-payload.json');
  console.log('\n\x1b[36m[FACTS 2] Sliding-Window Latency Budget Guard (.telemetry-payload.json):\x1b[0m');
  if (fs.existsSync(telemetryPath)) {
    const raw = JSON.parse(fs.readFileSync(telemetryPath, 'utf8'));
    console.log(`📡 Loaded ${raw.entries?.length || 0} rolling trajectory entries (Max Budget Window: ${raw.maxEntries || 10})`);
    if (raw.entries?.length > 0) {
      console.log(`   👉 Latest Step ${raw.entries[0].step}: ${raw.entries[0].tool} → ${raw.entries[0].target} (${raw.entries[0].durationMs}ms, domain=${raw.entries[0].domainRouted})`);
    }
  } else {
    console.log('❌ [NOT FOUND] Telemetry payload missing.');
  }

  // 📡 FACTS 3: 物理走查微內核與 5 大插件樹之實體檔案邊界
  console.log('\n\x1b[36m[FACTS 3] Plugin Tree Physical Manifest & Storage Footprint:\x1b[0m');
  const pluginDir = path.join(ROOT, '.cartographer/kernel/plugins/');
  if (fs.existsSync(pluginDir)) {
    const plugins = fs.readdirSync(pluginDir);
    for (const p of plugins) {
      const pPath = path.join(pluginDir, p);
      const stat = fs.statSync(pPath);
      console.log(`   • [Plugin Active] ${p.padEnd(26)} | Size: ${String(stat.size).padStart(5)} bytes | Modified: ${stat.mtime.toISOString().slice(0,19)}`);
    }
  } else {
    console.log('❌ [SECURITY BREACH] Micro-kernel plugin enclave untracked!');
  }

  // 📡 FACTS 4: 調度內核中樞，簽發動態防偽隨機浮水印並傾倒日誌
  console.log('\n\x1b[36m[FACTS 4] Micro-Kernel Router & Live Telemetry Dump:\x1b[0m');
  try {
    execFileSync(process.execPath, [path.join(ROOT, '.harness/bin/harness'), 'telemetry', '--dump'], { cwd: ROOT, stdio: 'inherit' });
  } catch (err) {
    console.log('❌ [Execution Fault] Failed to dump live telemetry via independent CLI forwarding.');
  }
  
  console.log('\n\x1b[35m========================================================================\x1b[0m');
}

main();
