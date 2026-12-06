#!/bin/sh
# Claude Code SessionStart hook (ADR-0010 section 4). Its stdout goes into the
# session context: the current branch, and a warning if the git hooks are off.

dir=${CLAUDE_PROJECT_DIR:-.}
branch=$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null || echo "(detached HEAD)")
echo "Git branch: $branch"

hooks=$(git -C "$dir" config --get core.hooksPath 2>/dev/null)
if [ "$hooks" != ".githooks" ]; then
  echo "WARNING: git hooks are not enabled (core.hooksPath is '${hooks:-unset}'). Run once: git config core.hooksPath .githooks"
fi

if [ "$branch" = "main" ]; then
  echo "You are on main. Create a topic branch before changing files (skill work-task)."
fi
exit 0
