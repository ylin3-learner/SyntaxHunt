#!/usr/bin/env node
// Application Facade — Thin CLI Wrapper for MCP / CI
// Delegates to core/application/harness-facade.mjs (the real implementation)
import fs from 'node:fs';
import path from 'node:path';
import { resolveHarnessPaths } from './lib/paths.mjs';
import { 
  describeCapabilities, 
  executeCapability 
} from '../../core/application/harness-facade.mjs';

const paths = resolveHarnessPaths();
const JSON_OUT = process.argv.includes('--json');
const tool = process.argv[2];

if (tool === '--describe') {
  console.log(JSON.stringify(describeCapabilities(), null, 2));
  process.exit(0);
}

if (!tool) {
  console.error('Usage: node harness-facade.mjs [--json] <tool_name> [args...]');
  console.error('       node harness-facade.mjs --describe');
  process.exit(1);
}

const args = {};
for (const arg of process.argv.slice(3)) {
  const [key, value] = arg.split('=');
  if (key.startsWith('--')) {
    args[key.slice(2)] = value === undefined ? true : value;
  }
}

try {
  const result = executeCapability(tool, args, paths.projectRoot);
  if (JSON_OUT) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(result.ok ? '✅' : '❌', tool);
    if (result.output) console.log(result.output);
    if (result.report) console.log(result.report);
  }
  process.exit(result.ok ? 0 : 1);
} catch (err) {
  console.error('❌', tool, err.message);
  process.exit(1);
}