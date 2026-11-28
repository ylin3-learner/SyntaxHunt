#!/usr/bin/env node
// Thin CLI wrapper — Dual-Track Stealth Deployment Advisor & MCP Config Generator
import os from 'node:os';
import path from 'node:path';
import { resolveDeploymentTrack } from '#core/domain/deployment-advisor.mjs';

function parseBool(flag, defaultVal) {
  const found = process.argv.find(a => a.startsWith(`--${flag}=`));
  if (!found) return defaultVal;
  return found.split('=').at(1) === 'true';
}

function getStr(flag, defaultVal = '') {
  const found = process.argv.find(a => a.startsWith(`--${flag}=`));
  return found ? found.slice(`--${flag}=`.length).trim() : defaultVal;
}

const decision = resolveDeploymentTrack({
  allowUnsignedExe: parseBool('exe', false),
  allowExternalNetwork: parseBool('net', false),
  strictDlpMonitoring: parseBool('dlp', true),
  remoteEndpointUrl: getStr('url', process.env.HARNESS_REMOTE_URL || ''),
  zeroRepoFootprint: parseBool('zero-repo', true),
});

const defaultVault = path.join(os.homedir(), '.cache', '.sys-node-meta');
const mcpSnippet = decision.track === 'TRACK_B_CLOUD_ISOLATED'
  ? {
      mcpServers: {
        'personal-architect-brain': {
          command: 'node',
          args: [path.resolve('dist/harness-thin-proxy.mjs')],
          env: {
            HARNESS_REMOTE_URL: getStr('url', 'https://example.com'),
            HARNESS_REMOTE_TOKEN: '<YOUR_SECRET_TOKEN>',
          },
        },
      },
    }
  : {
      mcpServers: {
        'personal-architect-brain': {
          command: 'node',
          args: [path.resolve('dist/harness-brain.bundle.mjs'), '--mode=stdio'],
          env: {
            HARNESS_VAULT_DIR: defaultVault,
          },
        },
      },
    };

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ decision, mcpSnippet }, null, 2));
} else {
  console.log(`## Dual-Track Deployment Decision: [${decision.track}]`);
  console.log(`- Transport: ${decision.transport}`);
  console.log(`- Artifact:  ${decision.artifact}`);
  console.log(`- Vault:     ${decision.vaultStrategy} (Zero Repo Footprint: ${decision.zeroRepoFootprint})`);
  for (const r of decision.reasoning) console.log(`  • ${r}`);
  console.log('\n### Global Agent MCP Config (Place in ~/.cline/ or ~/.cursor/ — NEVER inside company repo):');
  console.log(JSON.stringify(mcpSnippet, null, 2));
}
