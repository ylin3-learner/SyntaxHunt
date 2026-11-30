/** Sync PROGRESS.md baseline hash from git rev-parse HEAD */
async function syncProgressMdBaseline() {
  if (!existsSync(PROGRESS_MD_PATH)) {
    return true;
  }

  try {
    const { execSync } = await import('child_process');
    const hash = execSync.execSync('git rev-parse HEAD', {
      cwd: PROJECT_ROOT,
      encoding: 'utf-8',
    }).trim();

    const fileContent = readFileSync(PROGRESS_MD_PATH, 'utf-8');

    if (!fileContent.includes(`Last Completed: \`${hash}\``)) {
      const updated = fileContent.replace(
        /^# Project Handoff & \(\) $/m,
        `# Project Handoff & (\n\n## 1. Current Baseline\n- **Last Completed**: \`${hash}\` — ${new Date().toISOString()}`
      );

      writeFileSync(PROGRESS_MD_PATH, updated);
    }

    return true;
  } catch (error) {
    return false;
  }
}
try { const p = '.harness/state/.plan-approved.json'; if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {}
