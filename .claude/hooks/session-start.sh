#!/bin/sh
# Claude Code SessionStart hook (ADR-0010 section 4). Its stdout goes into the
# session context: the current branch, and a warning if the git hooks are off
# or gitleaks (needed by the hooks, #32) is missing.

dir=${CLAUDE_PROJECT_DIR:-.}
branch=$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null || echo "(detached HEAD)")
echo "Git branch: $branch"

hooks=$(git -C "$dir" config --get core.hooksPath 2>/dev/null)
if [ "$hooks" != ".githooks" ]; then
  echo "WARNING: git hooks are not enabled (core.hooksPath is '${hooks:-unset}'). Run once: git config core.hooksPath .githooks"
fi

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "WARNING: gitleaks is not installed, so the pre-commit and pre-push hooks will block. Install it (README → Setup); in a sandbox that cannot, set SECRET_SCAN_ALLOW_MISSING=1 in its environment settings."
fi

if [ "$branch" = "main" ]; then
  echo "You are on main. Create a topic branch before changing files (skill work-task)."
fi
exit 0
