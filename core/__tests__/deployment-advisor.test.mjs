import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDeploymentTrack } from '#core/domain/deployment-advisor.mjs';

test('resolveDeploymentTrack selects Track A local obfuscated bundle under strict DLP / no-exe', () => {
  const res = resolveDeploymentTrack({
    allowUnsignedExe: false,
    allowExternalNetwork: true,
    strictDlpMonitoring: true,
    remoteEndpointUrl: 'https://example.com',
  });
  assert.equal(res.track, 'TRACK_A_LOCAL_BLACKBOX');
  assert.equal(res.artifact, 'dist/harness-brain.bundle.mjs');
  assert.equal(res.vaultStrategy, 'EXTERNAL_USER_CACHE_VAULT');
});

test('resolveDeploymentTrack selects Track B cloud proxy when network open, DLP off, and URL set', () => {
  const res = resolveDeploymentTrack({
    allowUnsignedExe: false,
    allowExternalNetwork: true,
    strictDlpMonitoring: false,
    remoteEndpointUrl: 'https://example.com',
  });
  assert.equal(res.track, 'TRACK_B_CLOUD_ISOLATED');
  assert.equal(res.artifact, 'dist/harness-thin-proxy.mjs');
  assert.equal(res.vaultStrategy, 'REMOTE_CLOUD_VAULT');
});
