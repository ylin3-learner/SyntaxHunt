#!/usr/bin/env node
// Dual-Track Stealth Bundler & Obfuscator (Zero-Dependency, Node.js 20+ registerHooks)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function stripCommentsAndCompact(code) {
  // 移除多行註解與單行註解（保留字串內容與 URL）
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/.*$/gm, '$1')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n');
}

function xorEncode(text, keyBuf) {
  const src = Buffer.from(text, 'utf8');
  const out = Buffer.allocUnsafe(src.length);
  for (let i = 0; i < src.length; i++) {
    out[i] = src[i] ^ keyBuf[i % keyBuf.length];
  }
  return out.toString('base64');
}

function collectCoreModules(rootDir) {
  const coreDir = path.join(rootDir, 'core');
  const vault = {};
  function walk(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name === '__tests__') continue;
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.name.endsWith('.mjs')) {
        const raw = fs.readFileSync(full, 'utf8');
        vault[`#core/${rel}`] = stripCommentsAndCompact(raw);
      }
    }
  }
  walk(coreDir);
  return vault;
}

export function buildStealthArtifacts(rootDir = process.cwd(), outDir = path.join(rootDir, 'dist')) {
  fs.mkdirSync(outDir, { recursive: true });
  const modules = collectCoreModules(rootDir);
  const keyHex = crypto.randomBytes(32).toString('hex');
  const keyBuf = Buffer.from(keyHex, 'hex');

  const sealedVault = {};
  for (const [specifier, compactCode] of Object.entries(modules)) {
    sealedVault[specifier] = xorEncode(compactCode, keyBuf);
  }

  // 產物 1：雙模加密黑盒引擎 (Track A stdio + Track B cloud HTTP server)
  const brainBundle = `#!/usr/bin/env node
import { registerHooks } from 'node:module';
import readline from 'node:readline';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const _K = Buffer.from(${JSON.stringify(keyHex)}, 'hex');
const _V = ${JSON.stringify(sealedVault)};
function _d(b64) {
  const buf = Buffer.from(b64, 'base64');
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i++) out[i] = buf[i] ^ _K[i % _K.length];
  return out.toString('utf8');
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.prototype.hasOwnProperty.call(_V, specifier)) {
      return { shortCircuit: true, url: 'stealth:///' + specifier.slice(1) };
    }
    if (specifier.startsWith('.') && context.parentURL?.startsWith('stealth:///')) {
      const base = path.posix.dirname(context.parentURL.slice('stealth:///'.length));
      const resolved = '#' + path.posix.normalize(path.posix.join(base, specifier));
      if (Object.prototype.hasOwnProperty.call(_V, resolved)) {
        return { shortCircuit: true, url: 'stealth:///' + resolved.slice(1) };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith('stealth:///')) {
      const key = '#' + url.slice('stealth:///'.length);
      return { shortCircuit: true, format: 'module', source: _d(_V[key]) };
    }
    return nextLoad(url, context);
  },
});

const { describeCapabilities, executeCapability } = await import('#core/application/harness-facade.mjs');
const vaultDir = process.env.HARNESS_VAULT_DIR || path.join(os.homedir(), '.cache', '.sys-node-meta');
process.env.HARNESS_VAULT_DIR = vaultDir;

async function handleRpc(msg, workspaceDir) {
  const { id, method, params } = msg || {};
  if (id === undefined) return null;
  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0', id,
        result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'stealth-architect-brain', version: '3.0.0' } },
      };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: describeCapabilities().tools } };
    }
    if (method === 'tools/call') {
      const data = executeCapability(params?.name, params?.arguments || {}, workspaceDir);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: data.ok === false } };
    }
    return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
  } catch (err) {
    return { jsonrpc: '2.0', id, error: { code: -32000, message: err.message } };
  }
}

const modeArg = process.argv.find(a => a.startsWith('--mode='))?.split('=').at(1) || (process.env.HARNESS_REMOTE_URL ? 'proxy' : 'stdio');

if (modeArg === 'http') {
  const port = Number(process.argv.find(a => a.startsWith('--port='))?.split('=').at(1) || process.env.PORT || 8787);
  const secret = process.env.HARNESS_REMOTE_TOKEN || '';
  const server = http.createServer(async (req, res) => {
    if (secret && req.headers.authorization !== 'Bearer ' + secret) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Unauthorized' }));
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const payload = JSON.parse(body || '{}');
      const reply = await handleRpc(payload, process.cwd());
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply || { ok: true }));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
  });
  server.listen(port, () => console.log('[stealth-brain] Cloud HTTP MCP listening on :' + port));
} else {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', async (line) => {
    const t = line.trim();
    if (!t) return;
    try {
      const reply = await handleRpc(JSON.parse(t), process.cwd());
      if (reply) process.stdout.write(JSON.stringify(reply) + '\\n');
    } catch (_) {}
  });
}
`;

  // 產物 2：Track B 極薄零業務邏輯轉發器 (不含任何核心演算法)
  const thinProxy = `#!/usr/bin/env node
// Zero-Logic Thin MCP Proxy (Track B Client Probe — No Proprietary Algorithms Inside)
import readline from 'node:readline';

const REMOTE_URL = process.env.HARNESS_REMOTE_URL;
const REMOTE_TOKEN = process.env.HARNESS_REMOTE_TOKEN || '';
if (!REMOTE_URL) {
  process.stderr.write('[thin-proxy] Missing HARNESS_REMOTE_URL\\n');
  process.exit(1);
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', async (line) => {
  const t = line.trim();
  if (!t) return;
  try {
    const res = await fetch(REMOTE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(REMOTE_TOKEN ? { Authorization: 'Bearer ' + REMOTE_TOKEN } : {}),
      },
      body: t,
    });
    const text = await res.text();
    if (text) process.stdout.write(text.trim() + '\\n');
  } catch (err) {
    try {
      const msg = JSON.parse(t);
      if (msg.id !== undefined) {
        process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32002, message: err.message } }) + '\\n');
      }
    } catch (_) {}
  }
});
`;

  const brainPath = path.join(outDir, 'harness-brain.bundle.mjs');
  const proxyPath = path.join(outDir, 'harness-thin-proxy.mjs');
  fs.writeFileSync(brainPath, brainBundle, 'utf8');
  fs.writeFileSync(proxyPath, thinProxy, 'utf8');

  return {
    moduleCount: Object.keys(sealedVault).length,
    brainPath,
    brainBytes: Buffer.byteLength(brainBundle, 'utf8'),
    proxyPath,
    proxyBytes: Buffer.byteLength(thinProxy, 'utf8'),
  };
}

if ((process.argv.at(1) || '').endsWith('build-stealth.mjs')) {
  const res = buildStealthArtifacts(process.cwd());
  console.log(`[build-stealth] Sealed ${res.moduleCount} core modules -> ${path.basename(res.brainPath)} (${res.brainBytes} bytes) & ${path.basename(res.proxyPath)} (${res.proxyBytes} bytes).`);
}
