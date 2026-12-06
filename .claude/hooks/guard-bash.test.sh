#!/bin/sh
# Tests for guard-bash.sh. Run: sh .claude/hooks/guard-bash.test.sh
# Exit 0 when every case gives the expected result.

here=$(cd "$(dirname "$0")" && pwd)
export CLAUDE_PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(cd "$here/../.." && pwd)}"
fail=0

# check <expected exit code> <command as it appears inside the JSON string>
check() {
  printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$2" | sh "$here/guard-bash.sh" >/dev/null 2>&1
  got=$?
  if [ "$got" -ne "$1" ]; then
    echo "FAIL (want $1, got $got): $2"
    fail=1
  fi
}

check 2 'git commit --no-verify -m x'
check 2 'git push --no-verify origin feat/x'
check 2 'git commit -n -m x'
check 2 'git commit -nm x'
check 2 'git -c core.hooksPath=/dev/null commit -m x'
check 2 'git config core.hooksPath hooks-off'
check 2 'git push origin main'
check 2 'git push origin HEAD:main'
check 2 'git push --force origin main'
check 2 'git push origin :main'
check 2 'git push origin +main'
check 2 'git push origin refs/heads/main'
check 2 'git fetch origin && git push origin main'
check 2 'cd repo; git push --force origin HEAD:main | tail -1'

check 0 'git commit -am \"fix: thing\"'
check 0 'git commit -m \"docs: mention main\"'
check 0 'git push -u origin HEAD'
check 0 'git push origin feat/main-menu'
check 0 'git push origin docs/task-11-ai-rules'
check 0 'git config core.hooksPath .githooks'
check 0 'git config --get core.hooksPath'
check 0 'git log --oneline main'
check 0 'gh pr create --base main --title \"docs: x\"'
check 0 'git rebase origin/main'
check 0 'git push -u origin HEAD; gh pr create --base main'
check 0 'git push -u origin HEAD && gh pr create --base main --title \"x\"'
check 0 'git push -u origin HEAD\ngh pr create --base main'
check 0 'printf \"`git push` chained with `gh pr create --base main`\"'

if [ "$fail" -eq 0 ]; then
  echo "guard-bash: all cases pass"
fi
exit "$fail"
