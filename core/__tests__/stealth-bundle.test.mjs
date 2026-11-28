import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildStealthArtifacts } from '../../.harness/scripts/build-stealth.mjs';

test('buildStealthArtifacts seals core modules and executes valid JSON-RPC stdio MCP', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-stealth-'));
  try {
    const res = buildStealthArtifacts(process.cwd(), tmpOut);
    assert.ok(res.moduleCount >= 10);
    const bundleText = fs.readFileSync(res.brainPath, 'utf8');
    // 確保明文核心演算法函數名未直接暴露於打包檔中
    assert.doesNotMatch(bundleText, /calcWorkingSetEntropy/);
    assert.doesNotMatch(bundleText, /evaluateArchitecturalTaste/);

    // 實際透過 stdio 呼叫黑盒 MCP Server 的 initialize 與 tools/list
    const rpcInput = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    ].join('\n') + '\n';

    const stdout = execFileSync(process.execPath, [res.brainPath, '--mode=stdio'], {
      input: rpcInput,
      encoding: 'utf8',
      timeout: 5000,
    });
    const lines = stdout.trim().split(/\r?\n/).map(l => JSON.parse(l));
    assert.equal(lines.length, 2);
    assert.equal(lines.at(0).result.serverInfo.name, 'stealth-architect-brain');
    assert.ok(Array.isArray(lines.at(1).result.tools));
    assert.ok(lines.at(1).result.tools.length > 0);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
