#!/bin/sh
# Claude Code SessionStart hook (ADR-0010 section 4). Its stdout goes into the
# session context: the current branch, and a warning if the git hooks are off,
# gitleaks (needed by the hooks, #32) is missing, node_modules (commitlint,
# oxfmt and oxlint for the hooks, #101) is not installed, or user.email is not a
# GitHub noreply address (the pre-commit hook blocks it, #239).

dir=${CLAUDE_PROJECT_DIR:-.}
branch=$(git -C "$dir" symbolic-ref --short -q HEAD 2>/dev/null || echo "(detached HEAD)")
echo "Git branch: $branch"

hooks=$(git -C "$dir" config --get core.hooksPath 2>/dev/null)
if [ "$hooks" != ".githooks" ]; then
  echo "WARNING: git hooks are not enabled (core.hooksPath is '${hooks:-unset}'). Run once: git config core.hooksPath .githooks"
fi

email=$(git -C "$dir" config --get user.email 2>/dev/null)
case $email in
  ?*@users.noreply.github.com) ;;
  *) echo "WARNING: git user.email is '${email:-unset}', not a GitHub noreply address, so the pre-commit hook will block every commit (#239). Run once: git config user.email <id>+<login>@users.noreply.github.com" ;;
esac

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "WARNING: gitleaks is not installed, so the pre-commit and pre-push hooks will block. Install it (README → Setup); in a sandbox that cannot, set SECRET_SCAN_ALLOW_MISSING=1 in its environment settings."
fi

if [ ! -x "$dir/node_modules/.bin/commitlint" ]; then
  echo "WARNING: node_modules is missing, so the commit-msg and pre-commit hooks (commitlint, oxfmt, oxlint) will block every commit. Run once: pnpm run setup --no-browsers"
fi

if [ "$branch" = "main" ]; then
  echo "You are on main. Create a topic branch before changing files (skill work-task)."
fi
exit 0
