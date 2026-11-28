// Pure Domain Decision Engine — Dual-Track Stealth Deployment Advisor (Zero I/O)

/**
 * 根據企業環境限制條件，確定性決定最佳雙軌部署策略與傳輸模式
 */
export function resolveDeploymentTrack({
  allowUnsignedExe = false,
  allowExternalNetwork = false,
  strictDlpMonitoring = true,
  remoteEndpointUrl = '',
  zeroRepoFootprint = true,
} = {}) {
  const hasRemote = typeof remoteEndpointUrl === 'string' && /^https?:\/\//i.test(remoteEndpointUrl.trim());
  const canUseCloud = Boolean(allowExternalNetwork) && !strictDlpMonitoring && hasRemote;

  const track = canUseCloud ? 'TRACK_B_CLOUD_ISOLATED' : 'TRACK_A_LOCAL_BLACKBOX';
  const transport = canUseCloud ? 'HTTPS_THIN_PROXY' : 'STDIO_OBFUSCATED_BUNDLE';
  const artifact = canUseCloud
    ? 'dist/harness-thin-proxy.mjs'
    : (allowUnsignedExe ? 'dist/harness-brain.exe' : 'dist/harness-brain.bundle.mjs');

  const reasoning = [];
  if (strictDlpMonitoring) {
    reasoning.push('Strict DLP active: prohibit sending company source diffs over external network -> enforce local RAM-only analysis.');
  } else if (!allowExternalNetwork) {
    reasoning.push('Air-gapped / offline corporate network: route to self-contained local black-box bundle.');
  } else if (hasRemote) {
    reasoning.push('Outbound HTTPS permitted with configured remote brain: offload all algorithms & state to private cloud.');
  } else {
    reasoning.push('No remote brain URL configured: fallback automatically to local black-box stdio mode.');
  }

  if (!allowUnsignedExe && track === 'TRACK_A_LOCAL_BLACKBOX') {
    reasoning.push('Unsigned .exe blocked by EDR/AppLocker: execute via whitelisted Node.js runtime with obfuscated ESM bundle.');
  }

  return {
    track,
    transport,
    artifact,
    zeroRepoFootprint: Boolean(zeroRepoFootprint),
    vaultStrategy: canUseCloud ? 'REMOTE_CLOUD_VAULT' : 'EXTERNAL_USER_CACHE_VAULT',
    autoFailoverSupported: true,
    reasoning,
  };
}
