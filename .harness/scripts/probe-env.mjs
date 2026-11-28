#!/usr/bin/env node
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const PROFILE_PATH = path.join(ROOT, ".cartographer", "env-profile.json");
const args = process.argv.slice(2);

function getEnvFingerprint() {
  const raw = [process.platform, process.arch, process.version, process.env.SHELL || process.env.ComSpec || "unknown", ROOT].join("|");
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
}

function runFreshProbe(fingerprint) {
  const tmpFile = path.join(os.tmpdir(), `harness-probe-${Date.now()}.txt`);
  let safeWriteOk = false;
  try {
    execFileSync(process.execPath, [path.join(ROOT, ".harness", "scripts", "safe-write.mjs"), tmpFile], {
      input: "probe-ok\n",
      stdio: ["pipe", "pipe", "pipe"]
    });
    safeWriteOk = fs.existsSync(tmpFile) && fs.readFileSync(tmpFile, "utf8") === "probe-ok\n";
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  } catch {}

  return {
    fingerprint,
    updatedAt: new Date().toISOString(),
    platform: process.platform,
    nodeVersion: process.version,
    shell: process.env.SHELL || process.env.ComSpec || "unknown",
    capabilities: { safeWriteAtomicPipe: safeWriteOk },
    recommendedProtocols: {
      targetedEdit_under50Lines: "使用 IDE 原生 edit/replace 工具，嚴禁在 Bash 中使用 sed 或多層正則跳脫",
      bulkOrComplexEdit_over50Lines: safeWriteOk
        ? "使用 node .harness/scripts/safe-write.mjs <targetPath> 透過 stdin 整檔原子寫入（自動強制 LF 換行）"
        : "使用 IDE 原生 write_to_file 工具整檔覆寫，寫完後執行 npm run harness:sync 清洗換行符"
    },
    learnedWorkarounds: []
  };
}

const fp = getEnvFingerprint();
let profile = null;

if (fs.existsSync(PROFILE_PATH) && !args.includes("--force")) {
  try {
    const cached = JSON.parse(fs.readFileSync(PROFILE_PATH, "utf8"));
    if (cached.fingerprint === fp) profile = cached;
  } catch {}
}

if (!profile) {
  profile = runFreshProbe(fp);
}

const failArg = args.find(a => a.startsWith("--record-fail="));
const fixArg = args.find(a => a.startsWith("--workaround="));
if (failArg && fixArg) {
  const avoid = failArg.slice("--record-fail=".length);
  const prefer = fixArg.slice("--workaround=".length);
  const existing = profile.learnedWorkarounds.find(w => w.avoid === avoid);
  if (existing) {
    existing.prefer = prefer;
    existing.hits = (existing.hits || 1) + 1;
    existing.lastSeen = new Date().toISOString();
  } else {
    profile.learnedWorkarounds.push({ avoid, prefer, hits: 1, lastSeen: new Date().toISOString() });
  }
  profile.updatedAt = new Date().toISOString();
}

fs.mkdirSync(path.dirname(PROFILE_PATH), { recursive: true });
fs.writeFileSync(PROFILE_PATH, JSON.stringify(profile, null, 2) + "\n", "utf8");

console.log("🧬 [Self-Evolving Environment Profile]");
console.log(JSON.stringify(profile, null, 2));
