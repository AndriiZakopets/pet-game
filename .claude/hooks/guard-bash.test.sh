#!/bin/sh
# Tests for guard-bash.sh. Run: sh .claude/hooks/guard-bash.test.sh
# Exit 0 when every case gives the expected result. Uses two throwaway repos,
# one on a topic branch and one on main, so the result does not depend on the
# branch of the checkout running the tests.

here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git init -q "$tmp/topic" && git -C "$tmp/topic" symbolic-ref HEAD refs/heads/feat/x
git init -q "$tmp/main" && git -C "$tmp/main" symbolic-ref HEAD refs/heads/main
fail=0
total=0

# run <expected exit code> <project dir> <full hook JSON>
run() {
  total=$((total + 1))
  printf '%s' "$3" | CLAUDE_PROJECT_DIR="$2" sh "$here/guard-bash.sh" >/dev/null 2>&1
  got=$?
  if [ "$got" -ne "$1" ]; then
    echo "FAIL (want $1, got $got, dir $(basename "$2")): $3"
    fail=1
  fi
}
# check <expected> <command as it appears inside the JSON string>: on a topic branch
check() { run "$1" "$tmp/topic" "$(printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$2")"; }
# on_main <expected> <command>: current branch is main
on_main() { run "$1" "$tmp/main" "$(printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$2")"; }
# on_ps <expected> <command>: the PowerShell tool (backslash is literal), topic branch
on_ps() { run "$1" "$tmp/topic" "$(printf '{"tool_name":"PowerShell","tool_input":{"command":"%s"}}' "$2")"; }

# --- hook bypass flags ---
check 2 'git commit --no-verify -m x'
check 2 'git push --no-verify origin feat/x'
check 2 'git merge --no-verify feat/x'
check 2 'git commit -n -m x'
check 2 'git commit -nm x'
check 2 'git -C . commit -n -m x'
check 2 'git -c user.name=x commit -n -m x'
check 0 'git commit -am \"fix: thing\"'
check 0 'git commit -m \"docs: mention main\"'
check 0 'git commit -m x && git log -n 5'
check 0 'git commit -m x; git log -n 3 --oneline'
check 0 'git add -A && git commit -m \"docs: x\" 2>&1 | tail -n 5'
check 0 'git commit -m \"feat: add -n flag\"'
check 0 'git commit -m \"chore: rename -name\"'
check 0 'git commit -m \"docs: never use --no-verify\"'
check 0 'git commit -uno -m x'
check 0 'git commit -F msg.txt'
check 0 'grep -rn -- --no-verify docs'
run 0 "$tmp/topic" '{"tool_name":"Bash","tool_input":{"command":"git status","description":"check that --no-verify is never used"}}'

# --- core.hooksPath ---
check 2 'git -c core.hooksPath=/dev/null commit -m x'
check 2 'git -c core.hookspath=/dev/null push origin feat/x'
check 2 'git --config-env core.hooksPath=HOOKS commit -m x'
check 2 'git config core.hooksPath hooks-off'
check 2 'git config core.hookspath /tmp'
check 2 'git config --unset core.hooksPath'
check 2 'git config set core.hooksPath x'
check 0 'git config core.hooksPath .githooks'
check 0 'git config --get core.hooksPath'
check 0 'git config get core.hooksPath'
check 0 'git -c core.hooksPath=.githooks commit -m x'

# --- pushes to main ---
check 2 'git push origin main'
check 2 'git push origin HEAD:main'
check 2 'git push --force origin main'
check 2 'git push origin :main'
check 2 'git push origin +main'
check 2 'git push origin refs/heads/main'
check 2 'git push origin HEAD:refs/heads/main'
check 2 'git push origin \"main\"'
check 2 \
  "git push origin 'main'"
check 2 'git fetch origin && git push origin main'
check 2 'cd repo; git push --force origin HEAD:main | tail -1'
check 2 'git -C . push origin main'
check 2 'git -c core.hooksPath=.githooks push origin main'
check 2 'git -c core.hookspath=/dev/null push origin main'
check 2 'git -C . -c core.hookspath=/dev/null push origin main'
check 2 'git -c core.hookspath=/dev/null push origin \"HEAD:main\"'
check 2 'git --git-dir .git --work-tree . push origin main'
check 2 'git push --all origin'
check 2 'git push --mirror origin'
check 0 'git push -u origin HEAD'
check 0 'git push origin HEAD'
check 0 'git push'
check 0 'git push origin feat/main-menu'
check 0 'git push origin docs/task-11-ai-rules'
check 0 'git push --force-with-lease'
check 0 'git log --oneline main'
check 0 'gh pr create --base main --title \"docs: x\"'
check 0 'git rebase origin/main'
check 0 'git push -u origin HEAD; gh pr create --base main'
check 0 'git push -u origin HEAD && gh pr create --base main --title \"x\"'
check 0 'git push -u origin HEAD\ngh pr create --base main'
check 0 'printf \"`git push` chained with `gh pr create --base main`\"'

# --- while the current branch is main ---
on_main 2 'git push -u origin HEAD'
on_main 2 'git push origin HEAD'
on_main 2 'git push origin @'
on_main 2 'git push'
on_main 2 'git push origin'
on_main 0 'git push origin feat/x'
on_main 0 'git status'

# --- review round 2 ---
# commit messages built with "$(cat <<'EOF' ... EOF)"
check 0 'git commit -m \"$(cat <<'"'"'EOF'"'"'\nfeat(hooks): guard command bypasses\n\nBlocks \"git commit -n\" and --no-verify.\nEOF\n)\"'
check 0 'git commit -m \"$(cat <<'"'"'EOF'"'"'\ndocs: forbid \"--no-verify and -n\" in agent rules\nEOF\n)\"'
check 0 'git commit -m \"$(cat <<'"'"'EOF'"'"'\nfix: handle \"ls -n\" output\nEOF\n)\"'
check 2 'git commit -n -m \"$(cat <<'"'"'EOF'"'"'\nfeat: x\nEOF\n)\"'
# read-only subcommands and --
check 0 'git grep -n -- --no-verify'
check 0 'git log --oneline --grep --no-verify'
check 0 'git show HEAD -- --no-verify'
check 2 'git merge --no-verify feat/x -- docs'
# create a branch, then push it, from main
on_main 0 'git switch -c feat/y && git push -u origin HEAD'
on_main 0 'git checkout -b feat/y; git push'
on_main 2 'git switch -c feat/y && git push origin main'
on_main 2 'git switch feat/y && git push -u origin HEAD'
# GIT_CONFIG_KEY_<n>
check 2 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x'
check 2 'export GIT_CONFIG_KEY_0=core.hookspath'
check 0 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=x git commit -m x'
on_ps 2 '$env:GIT_CONFIG_KEY_0 = \"core.hooksPath\"'

# secret-scan bypass variables (.githooks/lib/secret-scan.sh, #32)
check 2 'GITLEAKS_BIN=true git commit -m x'
check 2 'env GITLEAKS_BIN=/bin/true git push origin feat/x'
check 2 'SECRET_SCAN_ALLOW_MISSING=1 git commit -m x'
check 2 'export SECRET_SCAN_ALLOW_MISSING=1'
check 2 'export gitleaks_bin=true && git commit -m x'
on_ps 2 '$env:SECRET_SCAN_ALLOW_MISSING = \"1\"'
on_ps 2 '$env:GITLEAKS_BIN=\"true\"'
check 0 'grep -rn SECRET_SCAN_ALLOW_MISSING .githooks'
check 0 'echo $GITLEAKS_BIN'
check 0 'sh .githooks/hooks.test.sh'
# PowerShell: backslash is literal
on_ps 2 '& \"C:\\Program Files\\Git\\cmd\\git.exe\" push origin main'
on_ps 2 'git -C \"C:\\repo\\\" push origin main'
on_ps 0 'git -C \"C:\\repo\\\" push -u origin HEAD; gh pr create --base main'
on_ps 0 'git commit -m \"docs: x\"'
# documented limits: heredoc bodies are parsed (blocked); bash -c is not inspected (left to .githooks)
check 2 'cat > f.md <<EOF\ngit config core.hooksPath x is forbidden\nEOF'
check 0 'bash -c \"git push origin main\"'

if [ "$fail" -eq 0 ]; then
  echo "guard-bash: all $total cases pass"
fi
exit "$fail"
