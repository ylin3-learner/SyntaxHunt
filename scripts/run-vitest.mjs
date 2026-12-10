// Windows drive-letter case guard for Vitest.
//
// Root cause (verified 2026-12-10): when the shell inherits a lower-case
// drive path (e.g. git-bash `/d/...` -> `d:\...`), `process.cwd()` stays
// lower-case and Vitest loads `@vitest/runner` twice under different path
// spellings (`D:\...` for the runner core vs `file:///d:/...` for test
// files). `describe()` imported from 'vitest' then registers into the
// *other* runner instance, so every suite fails with
// "No test suite found in file ...". Global `describe` works, imported
// `describe` does not — the tell-tale symptom.
//
// Fix: always spawn the Vitest CLI from a process whose cwd uses the
// upper-case drive letter, so both sides resolve to one module instance.
// On non-Windows platforms this is a no-op pass-through.
//
// Usage: node scripts/run-vitest.mjs <vitest args...>
import { spawnSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const toUpperDrive = (p) => p.replace(/^([a-zA-Z]):/, (_, d) => `${d.toUpperCase()}:`);
const root = process.platform === 'win32' ? toUpperDrive(resolve('.')) : resolve('.');
const cli = join(root, 'node_modules', 'vitest', 'vitest.mjs');
const args = process.argv.slice(2);

const res = spawnSync(process.execPath, [cli, ...args], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
});

if (res.error) {
  console.error(`[run-vitest] failed to launch vitest CLI: ${res.error.message}`);
  process.exit(1);
}
process.exit(res.status ?? 1);
