#!/usr/bin/env node
// Driving Adapter 1: Zero-dependency MCP Server (JSON-RPC 2.0 over stdio)
import readline from 'node:readline';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveHarnessPaths } from './lib/paths.mjs';
import { describeCapabilities, executeCapability } from '../../core/application/harness-facade.mjs';

const rl = readline.createInterface({ input: process.stdin, terminal: false });

function sendResponse(id, result) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}

function sendError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let msg;
  try {
    msg = JSON.parse(trimmed);
  } catch (_) {
    return;
  }

  const { id, method, params } = msg;
  if (id === undefined) return; // Ignore notifications

  try {
    if (method === 'initialize') {
      return sendResponse(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'agent-harness-kit', version: '3.0.0' },
      });
    }

    if (method === 'tools/list') {
      const { tools } = describeCapabilities();
      return sendResponse(id, { tools });
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      let args = params?.arguments || {};
      // 🛡️ Dependency inversion: Read RULES.json in .harness/, never in core/
      // Inject rulesConfig for audit_plan tool
      const paths = resolveHarnessPaths();
      if (toolName === 'audit_plan') {
        const rulesPath = path.join(paths.stateDir, 'RULES.json');
        let rulesConfig = {};
        try {
          rulesConfig = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
        } catch (_) {
          rulesConfig = {};
        }
        args = { ...args, rulesConfig };
      }
      const data = executeCapability(toolName, args, paths.projectRoot);
      // 🔒 第一道鎖：狀態機寫入物理鎖
      // 當 audit_plan 回傳 ok: true → 寫入 .plan-approved.json (有效期 30 分鐘)
      // 當 audit_plan 回傳 ok: false → 刪除 .plan-approved.json (上鎖)
      if (toolName === 'audit_plan' && data.ok) {
        const approvalPath = path.join(paths.stateDir, '.plan-approved.json');
        const expiryMinutes = 30;
        const now = Date.now();
        const planMarkdown = args.planMarkdown || '';
        const sha256 = crypto.createHash('sha256').update(planMarkdown + now).digest('hex');
        const payload = {
          approved: true,
          planHash: sha256,
          approvedAt: now,
          expiryAt: now + expiryMinutes * 60 * 1000,
          planSummary: planMarkdown.substring(0, 100) + (planMarkdown.length > 100 ? '...' : '')
        };
        try {
          fs.mkdirSync(path.dirname(approvalPath), { recursive: true });
          fs.writeFileSync(approvalPath, JSON.stringify(payload, null, 2));
        } catch (_) {}
      } else if (toolName === 'audit_plan' && !data.ok) {
        const approvalPath = path.join(paths.stateDir, '.plan-approved.json');
        try {
          fs.unlinkSync(approvalPath);
        } catch (_) {
          fs.writeFileSync(approvalPath, JSON.stringify({ approved: false, reason: 'audit_plan failed' }));
        }
      }
      return sendResponse(id, {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
        isError: data.ok === false,
      });
    }

    return sendError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    return sendError(id, -32000, err.message);
  }
});
