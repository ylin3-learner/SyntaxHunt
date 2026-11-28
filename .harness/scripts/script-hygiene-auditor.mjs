#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const EXCLUDE = new Set(["node_modules", ".git", "templates", ".cartographer", "dist"]);

function collectMjs(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDE.has(ent.name)) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) collectMjs(full, out);
    else if (ent.name.endsWith(".mjs")) out.push(path.relative(ROOT, full).replace(/\\/g, "/"));
  }
  return out;
}

const allFiles = collectMjs(ROOT);
const fileSet = new Set(allFiles);
const adj = new Map(allFiles.map(f => [f, new Set()]));

for (const rel of allFiles) {
  const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
  for (const target of allFiles) {
    if (target === rel) continue;
    const base = path.basename(target);
    if (content.includes(base) || content.includes(target.replace(/^core\//, "#core/"))) {
      adj.get(rel).add(target);
    }
  }
}

// 6 大根入口種子
const seeds = new Set(["init.mjs", "core/application/harness-facade.mjs", ".harness/scripts/mcp-server.mjs"]);
const pkgRaw = fs.readFileSync(path.join(ROOT, "package.json"), "utf8");
for (const f of allFiles) {
  if (f.startsWith("core/__tests__/") || pkgRaw.includes(path.basename(f))) seeds.add(f);
}
const hooksDir = path.join(ROOT, ".harness", "hooks");
if (fs.existsSync(hooksDir)) {
  for (const h of fs.readdirSync(hooksDir)) {
    const hContent = fs.readFileSync(path.join(hooksDir, h), "utf8");
    for (const f of allFiles) if (hContent.includes(path.basename(f))) seeds.add(f);
  }
}

const visited = new Set();
const queue = [...seeds].filter(s => fileSet.has(s));
while (queue.length > 0) {
  const curr = queue.shift();
  if (visited.has(curr)) continue;
  visited.add(curr);
  for (const next of adj.get(curr) || []) {
    if (!visited.has(next)) queue.push(next);
  }
}

const orphans = allFiles.filter(f => !visited.has(f));
console.log("=== Deterministic 6-Entrance Reachability Audit ===");
console.log(`Active .mjs: ${allFiles.length} | Reachable: ${visited.size} | Orphans: ${orphans.length}`);
if (orphans.length > 0) {
  console.log("Orphan files:");
  orphans.forEach(o => console.log("  - " + o));
}
