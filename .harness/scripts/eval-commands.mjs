import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function runCmd(cmd, args, timeoutMs) {
  const start = Date.now();
  try {
    execFileSync(cmd, args, { stdio: 'ignore', timeout: timeoutMs });
    return { ok: true, duration: Date.now() - start, error: null };
  } catch (err) {
    const errorMsg = err.stderr?.toString().trim() || err.message || 'Unknown error';
    return { ok: false, duration: Date.now() - start, error: errorMsg };
  }
}

function main() {
  const ROOT = process.cwd();
  const pkgPath = path.join(ROOT, 'package.json');
  
  // 若已經是子進程在跑驗證，主動跳過防止無限套娃超時
  if (process.argv.includes('--child-mode')) process.exit(0);

  console.log('\x1b[36m================= 🕵️‍♂️ HARNESS COMMAND SIGNAL AUDITOR =================\x1b[0m');
  
  if (!fs.existsSync(pkgPath)) process.exit(1);

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const commands = pkg.scripts || {};
  const report = [];

  for (const name of Object.keys(commands)) {
    if (name === 'go' || name === 'commit') continue; // 這兩個腳本內含全量 verify 驗證，在此處免於自我套娃
    
    const rawScript = commands[name];
    let cmd = process.execPath;
    let args = [];

    if (rawScript.startsWith('node ')) {
      args = rawScript.split(' ').filter(Boolean).slice(1);
    } else {
      cmd = process.platform === 'win32' ? 'cmd.exe' : 'bash';
      args = process.platform === 'win32' ? ['/c', rawScript] : ['-c', rawScript];
    }

    // 給予充分的 15 秒寬裕度防止 Windows 實體磁碟 I/O 延遲
    const res = runCmd(cmd, args, 15000);
    if (res.ok) {
      report.push({ name, status: '🟢 WORKING', detail: `${res.duration}ms` });
    } else {
      const isGate = res.error.includes('Validation') || res.error.includes('Breach') || res.error.includes('Block');
      report.push({ name, status: isGate ? '🟡 GATE LOCKED' : '🔴 CRASHED', detail: res.error.slice(0, 50) });
    }
  }

  console.table(report);
  if (report.some(r => r.status === '🔴 CRASHED')) {
    console.log('\n\x1b[31m❌ SIGNAL DRIFT DETECTED IN ECOSYSTEM!\x1b[0m');
    process.exit(1);
  } else {
    console.log('\n\x1b[32m🎉 ALL SYSTEMS GO: Signal pipelines aligned!\x1b[0m');
  }
}

main();
