---
description: Safely commit work, generate ground-truth .cartographer/HANDOFF.md, and prepare seamless session transfer without ever losing uncommitted edits.
---
# Skill: /handoff (Commit-First Ground-Truth Checkpoint)

## Strict Execution Order (NEVER Invert)
1. **Commit Dirty Work First**: If `git status --porcelain` is non-empty, **NEVER** run `git reset --hard` or `git checkout -- .`. Stage and commit your changes first using `.gitmessage` format—the `pre-commit` and `post-commit` hooks will automatically run `handoff-pack.mjs` and sync `.cartographer/HANDOFF.md` & `.harness/state/PROGRESS.md`.
2. **Verify Clean Snapshot**: If no new commit was needed, run `node .harness/scripts/handoff-pack.mjs` to refresh `.cartographer/HANDOFF.md`.
3. **Report Summary**: Present the checkpoint summary from `.cartographer/HANDOFF.md` and `git push` if requested.
