#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const pkg = fs.existsSync('package.json') ? fs.readFileSync('package.json', 'utf8') : '';
const scriptsDir = path.join(ROOT, '.harness', 'scripts');
const domainDir = path.join(ROOT, 'core', 'domain');

let harnessCorpus = pkg + '\n';
for (const h of ['pre-commit', 'pre-push']) {
  const hp = path.join(ROOT, '.git', 'hooks', h);
  if (fs.existsSync(hp)) harnessCorpus += fs.readFileSync(hp, 'utf8') + '\n';
}

function readAllMjs(dir) {
  let out = '';
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out += readAllMjs(full);
    else if (entry.name.endsWith('.mjs')) out += `\n// FILE: ${entry.name}\n` + fs.readFileSync(full, 'utf8');
  }
  return out;
}
harnessCorpus += readAllMjs(path.join(ROOT, '.harness'));

const unwiredFns = [];
let totalFns = 0;
if (fs.existsSync(domainDir)) {
  for (const file of fs.readdirSync(domainDir).filter((f) => f.endsWith('.mjs'))) {
    const code = fs.readFileSync(path.join(domainDir, file), 'utf8');
    const fns = [...code.matchAll(/export\s+function\s+([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
    for (const fn of fns) {
      totalFns++;
      if (!harnessCorpus.includes(fn)) unwiredFns.push(`${file} -> ${fn}()`);
    }
  }
}

const orphanScripts = [];
const hubs = new Set(['verify.mjs', 'go.mjs', 'mcp-server.mjs', 'safe-commit.mjs', 'harness.mjs', 'sync-adapters.mjs', 'init-project.mjs', 'audit-wiring.mjs']);
if (fs.existsSync(scriptsDir)) {
  for (const sf of fs.readdirSync(scriptsDir).filter((f) => f.endsWith('.mjs'))) {
    if (hubs.has(sf)) continue;
    const otherCorpus = harnessCorpus.replace(new RegExp(`// FILE: ${sf}[\\s\\S]*?(?=// FILE:|$)`, 'g'), '');
    if (!otherCorpus.includes(sf)) orphanScripts.push(sf);
  }
}

console.log(`🔌 [Wiring Audit] Core functions wired: ${totalFns - unwiredFns.length}/${totalFns} | Orphan scripts: ${orphanScripts.length}`);
if (unwiredFns.length > 0) console.log(`   Unwired domain fns: ${unwiredFns.join(', ')}`);
if (orphanScripts.length > 0) console.log(`   Orphan scripts: ${orphanScripts.join(', ')}`);
